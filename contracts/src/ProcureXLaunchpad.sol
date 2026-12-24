// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FullMath, Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

interface IGradPool {
    function seedInitialLiquidity(uint256 tokenAmount, uint256 myrcAmount, uint256 deadline)
        external
        returns (uint256 lockedShares);
    function swap(address tokenIn, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline)
        external
        returns (uint256 amountOut);
}

interface IGradPoolFactory {
    function createGraduatedPool(
        address token,
        address myrc,
        address creatorFeeRecipient,
        address treasuryPrize
    ) external returns (address poolAddr);
}

interface ICoreRouter {
    function swapExactIn(
        address[] calldata path,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    ) external returns (uint256 amountOut);
}

/// @title LaunchToken
/// @notice Fixed-supply immutable ERC-20 (zero mint function after deploy).
contract LaunchToken {
    string public name;
    string public symbol;
    uint8 public constant decimals = 18;
    uint256 public immutable totalSupply;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory _name, string memory _symbol, uint256 _supply, address _mintTo) {
        require(_mintTo != address(0) && _supply > 0, "INVALID_INIT");
        name = _name;
        symbol = _symbol;
        totalSupply = _supply;
        balanceOf[_mintTo] = _supply;
        emit Transfer(address(0), _mintTo, _supply);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        return _transfer(msg.sender, to, amount);
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "INSUFFICIENT_ALLOWANCE");
        if (allowed != type(uint256).max) {
            allowance[from][msg.sender] = allowed - amount;
        }
        return _transfer(from, to, amount);
    }

    function _transfer(address from, address to, uint256 amount) internal returns (bool) {
        require(from != address(0) && to != address(0), "ZERO_ADDRESS");
        require(balanceOf[from] >= amount, "INSUFFICIENT_BALANCE");
        unchecked {
            balanceOf[from] -= amount;
            balanceOf[to] += amount;
        }
        emit Transfer(from, to, amount);
        return true;
    }
}

/// @title ProcureXLaunchpad (V2/V3 — Pons-Grade)
/// @notice Full Pons V2 + V3 mechanics on TEIZA NEXA backed by MYRC:
///         1. 70% Creator / 30% Protocol quote-only (MYRC) fee split on curve AND post-graduation
///         2. Atomic launchAndBuy (capped at 5,000 MYRC anti-rug)
///         3. 60-second anti-snipe fee decay (5% -> 1%); penalty routed 100% to Treasury & Prize Pool
///         4. Dual mode: Bonding Curve (V2) OR Instant Locked Pool (V3, >= 5,000 MYRC)
///         5. Atomic buyWithToken Zap via ProcureXRouter StableSwap (e.g. USDC -> MYRC -> Token in 1 tx)
///         6. Immutable IPFS metadataURI support (Pinata) + 100% permanently locked LP at 0xdead
contract ProcureXLaunchpad is Ownable2Step, ReentrancyGuard {
    address public immutable myrc;
    address public immutable treasuryPrize;
    IGradPoolFactory public immutable poolFactory;
    ICoreRouter public immutable router;

    uint256 public constant TOTAL_SUPPLY = 1_000_000 ether;
    uint256 public constant CURVE_SUPPLY = 800_000 ether;
    uint256 public constant LP_RESERVE_SUPPLY = 200_000 ether;
    uint256 public constant VIRTUAL_MYRC = 15_000 ether;
    uint256 public constant GRADUATION_TARGET_MYRC = 50_000 ether;
    uint256 public constant MAX_CREATOR_INITIAL_BUY = 5_000 ether;
    uint256 public constant MIN_INSTANT_POOL_MYRC = 5_000 ether;
    uint256 public constant MAX_WALLET_OPENING_WINDOW = 50_000 ether; // 5% max wallet during first 60s
    uint256 public constant MAX_LAUNCH_FEE_MYRC = 500 ether;
    address public constant DEAD_ADDRESS = address(0xdead);

    uint16 public constant BASE_FEE_BPS = 100; // 1.00%
    uint16 public constant ANTI_SNIPE_MAX_FEE_BPS = 500; // 5.00% at t=0
    uint256 public constant ANTI_SNIPE_DURATION = 60; // decays linearly over 60s
    uint16 public constant CREATOR_FEE_SHARE_BPS = 7_000; // 70% creator / 30% protocol of base fee
    uint256 public constant BPS_DENOMINATOR = 10_000;

    uint256 public launchFeeMyrc = 25 ether; // Anti-spam creation fee routed 100% to treasuryPrize

    struct LaunchInfo {
        address token;
        address creator;
        address creatorFeeRecipient;
        string name;
        string symbol;
        string metadataURI;
        uint256 realMyrc;
        uint256 tokensRemaining;
        uint256 volumeMyrc;
        bool graduated;
        bool v3Instant;
        address graduatedPool;
        uint64 createdAt;
    }

    mapping(address => LaunchInfo) internal _launches;
    mapping(address => uint256) public claimableCreatorFees;
    mapping(address => mapping(address => uint256)) public openingWindowBought;
    address[] public allLaunches;

    event TokenLaunched(
        address indexed token,
        address indexed creator,
        address indexed creatorFeeRecipient,
        string name,
        string symbol,
        string metadataURI,
        bool v3Instant
    );
    event CurveBought(
        address indexed token,
        address indexed buyer,
        uint256 myrcIn,
        uint256 tokensOut,
        uint256 feeMyrc,
        uint256 creatorFeeMyrc
    );
    event CurveSold(
        address indexed token,
        address indexed seller,
        uint256 tokensIn,
        uint256 myrcOut,
        uint256 feeMyrc,
        uint256 creatorFeeMyrc
    );
    event CreatorFeesClaimed(address indexed recipient, uint256 amountMyrc);
    event LaunchFeeUpdated(uint256 newFeeMyrc);
    event CreatorFeeRecipientUpdated(
        address indexed token,
        address indexed previousRecipient,
        address indexed newRecipient
    );
    event TokenGraduatedBurn(address indexed token, uint256 burnedTokens);
    event TokenGraduated(
        address indexed token,
        address indexed pool,
        uint256 myrcLiquidity,
        uint256 tokenLiquidity,
        uint256 lockedLpShares
    );

    modifier ensureDeadline(uint256 deadline) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        _;
    }

    constructor(address _myrc, address _treasuryPrize, address _poolFactory, address _router) {
        require(
            _myrc != address(0) &&
                _treasuryPrize != address(0) &&
                _poolFactory != address(0) &&
                _router != address(0),
            "ZERO_ADDRESS"
        );
        myrc = _myrc;
        treasuryPrize = _treasuryPrize;
        poolFactory = IGradPoolFactory(_poolFactory);
        router = ICoreRouter(_router);
    }

    function setLaunchFee(uint256 newFeeMyrc) external onlyOwner {
        require(newFeeMyrc <= MAX_LAUNCH_FEE_MYRC, "FEE_TOO_HIGH");
        launchFeeMyrc = newFeeMyrc;
        emit LaunchFeeUpdated(newFeeMyrc);
    }

    function updateCreatorFeeRecipient(address token, address newRecipient) external {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "UPDATE_ON_GRADUATED_POOL");
        require(msg.sender == info.creatorFeeRecipient, "ONLY_CREATOR_RECIPIENT");
        require(newRecipient != address(0), "ZERO_ADDRESS");
        address prev = info.creatorFeeRecipient;
        info.creatorFeeRecipient = newRecipient;
        emit CreatorFeeRecipientUpdated(token, prev, newRecipient);
    }

    function launchCount() external view returns (uint256) {
        return allLaunches.length;
    }

    function getLaunch(address token) external view returns (LaunchInfo memory) {
        return _launches[token];
    }

    function getLaunches(uint256 offset, uint256 limit) external view returns (LaunchInfo[] memory list) {
        uint256 total = allLaunches.length;
        if (offset >= total || limit == 0) {
            return new LaunchInfo[](0);
        }
        if (limit > 100) limit = 100;
        uint256 end = offset + limit;
        if (end > total) end = total;
        uint256 count = end - offset;
        list = new LaunchInfo[](count);
        for (uint256 i = 0; i < count; i++) {
            list[i] = _launches[allLaunches[offset + i]];
        }
    }

    function getAllLaunches() external view returns (LaunchInfo[] memory list) {
        uint256 len = allLaunches.length > 100 ? 100 : allLaunches.length;
        list = new LaunchInfo[](len);
        for (uint256 i = 0; i < len; i++) {
            list[i] = _launches[allLaunches[i]];
        }
    }

    /// @notice Active fee bps for buying on a curve (linear anti-snipe decay 500 -> 100 over 60s).
    function currentBuyFeeBps(address token) public view returns (uint256) {
        LaunchInfo storage info = _launches[token];
        if (info.token == address(0) || info.graduated) return BASE_FEE_BPS;
        uint256 elapsed = block.timestamp >= info.createdAt ? block.timestamp - info.createdAt : 0;
        if (elapsed >= ANTI_SNIPE_DURATION) return BASE_FEE_BPS;
        uint256 extra = ((ANTI_SNIPE_MAX_FEE_BPS - BASE_FEE_BPS) * (ANTI_SNIPE_DURATION - elapsed)) /
            ANTI_SNIPE_DURATION;
        return BASE_FEE_BPS + extra;
    }

    /// @notice Convenience wrapper for zero-upfront V2 launch.
    function launchToken(string calldata name_, string calldata symbol_, string calldata metadataURI_)
        external
        nonReentrant
        returns (address token)
    {
        return _launchCurve(name_, symbol_, metadataURI_, msg.sender, 0);
    }

    /// @notice Pons V2 atomic launch + optional creator initial buy (capped at 5,000 MYRC, standard 1% fee).
    function launchAndBuy(
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialBuyMyrc,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (address token, uint256 tokensBought) {
        require(initialBuyMyrc <= MAX_CREATOR_INITIAL_BUY, "EXCEEDS_CREATOR_CAP");
        address recipient = feeRecipient_ == address(0) ? msg.sender : feeRecipient_;
        token = _launchCurve(name_, symbol_, metadataURI_, recipient, initialBuyMyrc);
        if (initialBuyMyrc > 0) {
            tokensBought = _buyCurve(_launches[token], msg.sender, msg.sender, initialBuyMyrc, 1, true);
        }
    }

    /// @notice Pons V3 instant locked pool launch (bypasses bonding curve, 100% LP locked at 0xdead from block 1).
    function launchInstantPool(
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialMyrcLiquidity,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (address token, address poolAddr) {
        require(bytes(name_).length > 0 && bytes(name_).length <= 48, "INVALID_NAME");
        require(bytes(symbol_).length > 0 && bytes(symbol_).length <= 12, "INVALID_SYMBOL");
        require(bytes(metadataURI_).length <= 280, "INVALID_METADATA");
        require(initialMyrcLiquidity >= MIN_INSTANT_POOL_MYRC, "BELOW_MIN_LIQUIDITY");

        _collectLaunchFee(msg.sender);

        address recipient = feeRecipient_ == address(0) ? msg.sender : feeRecipient_;
        token = address(new LaunchToken(name_, symbol_, TOTAL_SUPPLY, address(this)));

        uint256 balBefore = SafeTransferLib.balanceOf(myrc, address(this));
        SafeTransferLib.safeTransferFrom(myrc, msg.sender, address(this), initialMyrcLiquidity);
        uint256 recMyrc = SafeTransferLib.balanceOf(myrc, address(this)) - balBefore;
        require(recMyrc >= MIN_INSTANT_POOL_MYRC, "BELOW_MIN_LIQUIDITY");

        poolAddr = poolFactory.createGraduatedPool(token, myrc, recipient, treasuryPrize);

        SafeTransferLib.safeApprove(token, poolAddr, 0);
        SafeTransferLib.safeApprove(myrc, poolAddr, 0);
        SafeTransferLib.safeApprove(token, poolAddr, TOTAL_SUPPLY);
        SafeTransferLib.safeApprove(myrc, poolAddr, recMyrc);
        uint256 lockedShares = IGradPool(poolAddr).seedInitialLiquidity(TOTAL_SUPPLY, recMyrc, deadline);
        SafeTransferLib.safeApprove(token, poolAddr, 0);
        SafeTransferLib.safeApprove(myrc, poolAddr, 0);

        LaunchInfo storage info = _launches[token];
        info.token = token;
        info.creator = msg.sender;
        info.creatorFeeRecipient = recipient;
        info.name = name_;
        info.symbol = symbol_;
        info.metadataURI = metadataURI_;
        info.graduated = true;
        info.v3Instant = true;
        info.graduatedPool = poolAddr;
        info.createdAt = uint64(block.timestamp);
        allLaunches.push(token);

        emit TokenLaunched(token, msg.sender, recipient, name_, symbol_, metadataURI_, true);
        emit TokenGraduated(token, poolAddr, recMyrc, TOTAL_SUPPLY, lockedShares);
    }

    function quoteBuy(address token, uint256 myrcIn)
        public
        view
        returns (uint256 tokensOut, uint256 feeMyrc)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        require(myrcIn > 0, "ZERO_INPUT");

        uint256 activeBps = currentBuyFeeBps(token);
        feeMyrc = (myrcIn * activeBps + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        if (feeMyrc >= myrcIn) return (0, feeMyrc);
        uint256 netIn = myrcIn - feeMyrc;
        uint256 remainingNetNeeded = GRADUATION_TARGET_MYRC - info.realMyrc;
        if (netIn > remainingNetNeeded) {
            netIn = remainingNetNeeded;
            uint256 denom = BPS_DENOMINATOR - activeBps;
            uint256 usedGross = (netIn * BPS_DENOMINATOR + denom - 1) / denom;
            if (usedGross > myrcIn) usedGross = myrcIn;
            feeMyrc = usedGross - netIn;
        }

        uint256 vMyrc = VIRTUAL_MYRC + info.realMyrc;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        tokensOut = FullMath.mulDiv(vTokens, netIn, vMyrc + netIn);
        if (tokensOut > info.tokensRemaining) tokensOut = info.tokensRemaining;
    }

    function quoteSell(address token, uint256 tokensIn)
        public
        view
        returns (uint256 myrcOut, uint256 feeMyrc)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        require(tokensIn > 0, "ZERO_INPUT");

        uint256 vMyrc = VIRTUAL_MYRC + info.realMyrc;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        uint256 grossOut = FullMath.mulDiv(vMyrc, tokensIn, vTokens + tokensIn);
        if (grossOut > info.realMyrc) grossOut = info.realMyrc;

        feeMyrc = (grossOut * BASE_FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        if (feeMyrc >= grossOut) return (0, feeMyrc);
        myrcOut = grossOut - feeMyrc;
    }

    function buy(address token, uint256 myrcIn, uint256 minTokensOut, uint256 deadline)
        external
        nonReentrant
        ensureDeadline(deadline)
        returns (uint256 tokensOut)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        return _buyCurve(info, msg.sender, msg.sender, myrcIn, minTokensOut, false);
    }

    /// @notice Atomic Zap: swap ANY core token (e.g. USDC via StableSwap A=50) -> MYRC -> curve or graduated pool.
    /// @param minMyrcFromZap Explicit Hop-1 slippage floor protecting graduation over-buy refunds against MEV sandwiches.
    function buyWithToken(
        address tokenIn,
        address launchTokenAddr,
        uint256 amountIn,
        uint256 minMyrcFromZap,
        uint256 minTokensOut,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 tokensOut) {
        LaunchInfo storage info = _launches[launchTokenAddr];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(tokenIn != address(0) && tokenIn != myrc, "USE_BUY_FOR_MYRC");
        require(amountIn > 0, "ZERO_INPUT");
        require(minMyrcFromZap > 0, "ZERO_MIN_MYRC");

        // Measure actual received input (safe for fee-on-transfer tokens)
        uint256 inBefore = SafeTransferLib.balanceOf(tokenIn, address(this));
        SafeTransferLib.safeTransferFrom(tokenIn, msg.sender, address(this), amountIn);
        uint256 receivedIn = SafeTransferLib.balanceOf(tokenIn, address(this)) - inBefore;
        require(receivedIn > 0, "ZERO_RECEIVED");

        SafeTransferLib.safeApprove(tokenIn, address(router), 0);
        SafeTransferLib.safeApprove(tokenIn, address(router), receivedIn);

        address[] memory path = new address[](2);
        path[0] = tokenIn;
        path[1] = myrc;

        uint256 mBefore = SafeTransferLib.balanceOf(myrc, address(this));
        router.swapExactIn(path, receivedIn, minMyrcFromZap, address(this), deadline);
        SafeTransferLib.safeApprove(tokenIn, address(router), 0);
        uint256 myrcReceived = SafeTransferLib.balanceOf(myrc, address(this)) - mBefore;
        require(myrcReceived >= minMyrcFromZap, "ZAP_SLIPPAGE");

        if (info.graduated) {
            SafeTransferLib.safeApprove(myrc, info.graduatedPool, 0);
            SafeTransferLib.safeApprove(myrc, info.graduatedPool, myrcReceived);
            tokensOut = IGradPool(info.graduatedPool).swap(
                myrc,
                myrcReceived,
                minTokensOut,
                msg.sender,
                deadline
            );
            SafeTransferLib.safeApprove(myrc, info.graduatedPool, 0);
        } else {
            tokensOut = _buyCurveFromHeldMyrc(info, msg.sender, myrcReceived, minTokensOut, false);
        }
    }

    function sell(address token, uint256 tokensIn, uint256 minMyrcOut, uint256 deadline)
        external
        nonReentrant
        ensureDeadline(deadline)
        returns (uint256 myrcOut)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        require(tokensIn > 0, "ZERO_INPUT");

        uint256 balBefore = SafeTransferLib.balanceOf(token, address(this));
        SafeTransferLib.safeTransferFrom(token, msg.sender, address(this), tokensIn);
        uint256 receivedTokens = SafeTransferLib.balanceOf(token, address(this)) - balBefore;
        require(receivedTokens > 0, "ZERO_RECEIVED");

        return _sellCurveFromHeldTokens(info, msg.sender, receivedTokens, minMyrcOut, msg.sender);
    }

    /// @notice Atomic Reverse Zap: sell launch token -> MYRC -> core token (e.g. USDC) in 1 tx.
    function sellToToken(
        address launchTokenAddr,
        address tokenOut,
        uint256 tokensIn,
        uint256 minTokenOut,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 amountOut) {
        LaunchInfo storage info = _launches[launchTokenAddr];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(tokenOut != address(0) && tokenOut != myrc, "USE_SELL_FOR_MYRC");
        require(tokensIn > 0, "ZERO_INPUT");

        uint256 balBefore = SafeTransferLib.balanceOf(launchTokenAddr, address(this));
        SafeTransferLib.safeTransferFrom(launchTokenAddr, msg.sender, address(this), tokensIn);
        uint256 receivedTokens = SafeTransferLib.balanceOf(launchTokenAddr, address(this)) - balBefore;
        require(receivedTokens > 0, "ZERO_RECEIVED");

        uint256 myrcOut;
        if (info.graduated) {
            uint256 mBefore = SafeTransferLib.balanceOf(myrc, address(this));
            SafeTransferLib.safeApprove(launchTokenAddr, info.graduatedPool, 0);
            SafeTransferLib.safeApprove(launchTokenAddr, info.graduatedPool, receivedTokens);
            IGradPool(info.graduatedPool).swap(launchTokenAddr, receivedTokens, 1, address(this), deadline);
            SafeTransferLib.safeApprove(launchTokenAddr, info.graduatedPool, 0);
            myrcOut = SafeTransferLib.balanceOf(myrc, address(this)) - mBefore;
        } else {
            myrcOut = _sellCurveFromHeldTokens(info, msg.sender, receivedTokens, 1, address(this));
        }
        require(myrcOut > 0, "ZERO_ZAP_OUTPUT");

        SafeTransferLib.safeApprove(myrc, address(router), 0);
        SafeTransferLib.safeApprove(myrc, address(router), myrcOut);

        address[] memory path = new address[](2);
        path[0] = myrc;
        path[1] = tokenOut;

        amountOut = router.swapExactIn(path, myrcOut, minTokenOut, msg.sender, deadline);
        SafeTransferLib.safeApprove(myrc, address(router), 0);
    }

    function _sellCurveFromHeldTokens(
        LaunchInfo storage info,
        address seller,
        uint256 receivedTokens,
        uint256 minMyrcOut,
        address myrcRecipient
    ) internal returns (uint256 myrcOut) {
        uint256 vMyrc = VIRTUAL_MYRC + info.realMyrc;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        uint256 grossOut = FullMath.mulDiv(vMyrc, receivedTokens, vTokens + receivedTokens);
        if (grossOut > info.realMyrc) grossOut = info.realMyrc;
        require(grossOut > 0, "INSUFFICIENT_MYRC_RESERVE");

        uint256 feeMyrc = (grossOut * BASE_FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        require(grossOut > feeMyrc, "DUST_OUTPUT");
        myrcOut = grossOut - feeMyrc;
        require(myrcOut >= minMyrcOut, "SLIPPAGE_EXCEEDED");

        info.realMyrc -= grossOut;
        info.tokensRemaining += receivedTokens;
        info.volumeMyrc += grossOut;

        uint256 cFee = (feeMyrc * CREATOR_FEE_SHARE_BPS) / BPS_DENOMINATOR;
        uint256 pFee = feeMyrc - cFee;
        claimableCreatorFees[info.creatorFeeRecipient] += cFee;

        SafeTransferLib.safeTransfer(myrc, treasuryPrize, pFee);
        if (myrcRecipient != address(this)) {
            SafeTransferLib.safeTransfer(myrc, myrcRecipient, myrcOut);
        }

        emit CurveSold(info.token, seller, receivedTokens, myrcOut, feeMyrc, cFee);
    }

    function _collectLaunchFee(address payer) internal {
        uint256 fee = launchFeeMyrc;
        if (fee == 0) return;
        uint256 balBefore = SafeTransferLib.balanceOf(myrc, address(this));
        SafeTransferLib.safeTransferFrom(myrc, payer, address(this), fee);
        uint256 rec = SafeTransferLib.balanceOf(myrc, address(this)) - balBefore;
        require(rec >= fee, "INSUFFICIENT_LAUNCH_FEE");
        SafeTransferLib.safeTransfer(myrc, treasuryPrize, rec);
    }

    function claimCreatorFees() external nonReentrant returns (uint256 amt) {
        amt = claimableCreatorFees[msg.sender];
        require(amt > 0, "NO_FEES");
        claimableCreatorFees[msg.sender] = 0;
        SafeTransferLib.safeTransfer(myrc, msg.sender, amt);
        emit CreatorFeesClaimed(msg.sender, amt);
    }

    function _launchCurve(
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256
    ) internal returns (address token) {
        require(bytes(name_).length > 0 && bytes(name_).length <= 48, "INVALID_NAME");
        require(bytes(symbol_).length > 0 && bytes(symbol_).length <= 12, "INVALID_SYMBOL");
        require(bytes(metadataURI_).length <= 280, "INVALID_METADATA");

        _collectLaunchFee(msg.sender);

        token = address(new LaunchToken(name_, symbol_, TOTAL_SUPPLY, address(this)));
        LaunchInfo storage info = _launches[token];
        info.token = token;
        info.creator = msg.sender;
        info.creatorFeeRecipient = feeRecipient_;
        info.name = name_;
        info.symbol = symbol_;
        info.metadataURI = metadataURI_;
        info.tokensRemaining = CURVE_SUPPLY;
        info.createdAt = uint64(block.timestamp);
        allLaunches.push(token);

        emit TokenLaunched(token, msg.sender, feeRecipient_, name_, symbol_, metadataURI_, false);
    }

    function _buyCurve(
        LaunchInfo storage info,
        address payer,
        address recipient,
        uint256 myrcIn,
        uint256 minTokensOut,
        bool exemptAntiSnipe
    ) internal returns (uint256 tokensOut) {
        require(myrcIn > 0, "ZERO_INPUT");
        uint256 balBefore = SafeTransferLib.balanceOf(myrc, address(this));
        SafeTransferLib.safeTransferFrom(myrc, payer, address(this), myrcIn);
        uint256 receivedIn = SafeTransferLib.balanceOf(myrc, address(this)) - balBefore;
        require(receivedIn > 0, "ZERO_RECEIVED");
        return _buyCurveFromHeldMyrc(info, recipient, receivedIn, minTokensOut, exemptAntiSnipe);
    }

    function _buyCurveFromHeldMyrc(
        LaunchInfo storage info,
        address recipient,
        uint256 receivedIn,
        uint256 minTokensOut,
        bool exemptAntiSnipe
    ) internal returns (uint256 tokensOut) {
        uint256 activeBps = exemptAntiSnipe ? BASE_FEE_BPS : currentBuyFeeBps(info.token);
        uint256 feeMyrc = (receivedIn * activeBps + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        require(receivedIn > feeMyrc, "DUST_INPUT");
        uint256 netIn = receivedIn - feeMyrc;
        uint256 usedGross = receivedIn;
        uint256 refundMyrc = 0;

        uint256 remainingNetNeeded = GRADUATION_TARGET_MYRC - info.realMyrc;
        if (netIn > remainingNetNeeded) {
            netIn = remainingNetNeeded;
            uint256 denom = BPS_DENOMINATOR - activeBps;
            usedGross = (netIn * BPS_DENOMINATOR + denom - 1) / denom;
            if (usedGross > receivedIn) usedGross = receivedIn;
            feeMyrc = usedGross - netIn;
            refundMyrc = receivedIn - usedGross;
        }

        uint256 vMyrc = VIRTUAL_MYRC + info.realMyrc;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        tokensOut = FullMath.mulDiv(vTokens, netIn, vMyrc + netIn);
        require(tokensOut > 0 && tokensOut <= info.tokensRemaining, "INSUFFICIENT_CURVE_TOKENS");
        require(tokensOut >= minTokensOut, "SLIPPAGE_EXCEEDED");

        if (!exemptAntiSnipe && block.timestamp < info.createdAt + ANTI_SNIPE_DURATION) {
            require(
                SafeTransferLib.balanceOf(info.token, recipient) + tokensOut <= MAX_WALLET_OPENING_WINDOW &&
                    openingWindowBought[info.token][recipient] + tokensOut <= MAX_WALLET_OPENING_WINDOW,
                "EXCEEDS_OPENING_MAX_WALLET"
            );
            openingWindowBought[info.token][recipient] += tokensOut;
        }

        info.realMyrc += netIn;
        info.tokensRemaining -= tokensOut;
        info.volumeMyrc += usedGross;

        // Base 1% fee splits 70/30 creator/protocol; any extra anti-snipe penalty goes 100% to Treasury/Prize!
        uint256 baseFee = (usedGross * BASE_FEE_BPS) / BPS_DENOMINATOR;
        if (baseFee > feeMyrc) baseFee = feeMyrc;
        uint256 cFee = (baseFee * CREATOR_FEE_SHARE_BPS) / BPS_DENOMINATOR;
        uint256 pFee = feeMyrc - cFee;

        claimableCreatorFees[info.creatorFeeRecipient] += cFee;
        SafeTransferLib.safeTransfer(myrc, treasuryPrize, pFee);
        SafeTransferLib.safeTransfer(info.token, recipient, tokensOut);
        if (refundMyrc > 0) {
            SafeTransferLib.safeTransfer(myrc, recipient, refundMyrc);
        }

        emit CurveBought(info.token, recipient, usedGross, tokensOut, feeMyrc, cFee);

        if (info.realMyrc >= GRADUATION_TARGET_MYRC) {
            _graduate(info);
        }
    }

    function _graduate(LaunchInfo storage info) internal {
        uint256 myrcLiq = info.realMyrc;
        uint256 totalHeldTokens = LP_RESERVE_SUPPLY + info.tokensRemaining;
        // Price-continuous graduation: match curve spot price (VIRTUAL_MYRC + myrcLiq) / totalHeldTokens (0.00% drop!)
        uint256 tokenLiq = FullMath.mulDiv(totalHeldTokens, myrcLiq, VIRTUAL_MYRC + myrcLiq);
        uint256 burnTokens = totalHeldTokens - tokenLiq;
        address tokenAddr = info.token;
        address creatorRec = info.creatorFeeRecipient;

        info.graduated = true;
        info.realMyrc = 0;
        info.tokensRemaining = 0;

        if (burnTokens > 0) {
            SafeTransferLib.safeTransfer(tokenAddr, DEAD_ADDRESS, burnTokens);
            emit TokenGraduatedBurn(tokenAddr, burnTokens);
        }

        address poolAddr = poolFactory.createGraduatedPool(tokenAddr, myrc, creatorRec, treasuryPrize);
        info.graduatedPool = poolAddr;

        SafeTransferLib.safeApprove(tokenAddr, poolAddr, 0);
        SafeTransferLib.safeApprove(myrc, poolAddr, 0);
        SafeTransferLib.safeApprove(tokenAddr, poolAddr, tokenLiq);
        SafeTransferLib.safeApprove(myrc, poolAddr, myrcLiq);

        uint256 lockedShares = IGradPool(poolAddr).seedInitialLiquidity(tokenLiq, myrcLiq, block.timestamp);

        SafeTransferLib.safeApprove(tokenAddr, poolAddr, 0);
        SafeTransferLib.safeApprove(myrc, poolAddr, 0);

        emit TokenGraduated(tokenAddr, poolAddr, myrcLiq, tokenLiq, lockedShares);
    }
}
