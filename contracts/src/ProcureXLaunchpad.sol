// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IComplianceRegistry} from "./ComplianceRegistry.sol";
import {LaunchToken} from "./LaunchToken.sol";
import {FullMath, Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

interface IGradPool {
    function seedInitialLiquidity(uint256 tokenAmount, uint256 quoteAmount, uint256 deadline)
        external
        returns (uint256 lockedShares);
    function swap(address tokenIn, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline)
        external
        returns (uint256 amountOut);
}

interface IGradPoolFactory {
    function createLaunchToken(
        string calldata name_,
        string calldata symbol_,
        uint256 totalSupply_,
        address mintTo
    ) external returns (address tokenAddr);
    function createGraduatedPool(
        address token,
        address quoteToken,
        address creatorFeeRecipient,
        address treasuryPrize,
        address complianceRegistry,
        bool complianceGated
    ) external returns (address poolAddr);
}

interface ICoreRouter {
    function getPool(address tokenA, address tokenB) external view returns (address);
    function swapExactIn(
        address[] calldata path,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    ) external returns (uint256 amountOut);
}

/// @title ProcureXLaunchpad (V2.8 Multi-Quote & Stock/RWA Pairing)
/// @notice Self-contained Pons-grade launchpad on TEIZA NEXA (zero Uniswap dependency):
///         1. Whitelisted multi-quote pairing (MYRC, USDC, TEIZA, SUKUK, XAUm, future tokenized stocks)
///         2. Per-launch immutable curve snapshots (owner config edits never distort active curves)
///         3. 70% Creator / 30% Protocol quote-only fee split paid strictly in the paired quote asset
///         4. Optional ERC-3643 / SSDID compliance gating enforced end-to-end on regulated RWAs & stocks
///         5. 60s anti-snipe fee decay (5% -> 1%), cumulative 5% opening wallet cap, 0.00% graduation drop
///         6. Atomic 2-hop & 3-hop Zaps via ProcureXRouter (with minQuoteFromZap MEV guard)
///         7. Dual mode: Bonding Curve (V2) OR Instant Locked Pool (V3) with LP burned to 0xdead
contract ProcureXLaunchpad is Ownable2Step, ReentrancyGuard {
    address public immutable myrc;
    address public immutable treasuryPrize;
    IGradPoolFactory public immutable poolFactory;
    ICoreRouter public immutable router;
    address public immutable complianceRegistry;

    uint256 public constant TOTAL_SUPPLY = 1_000_000 ether;
    uint256 public constant CURVE_SUPPLY = 800_000 ether;
    uint256 public constant LP_RESERVE_SUPPLY = 200_000 ether;
    uint256 public constant VIRTUAL_MYRC = 15_000 ether;
    uint256 public constant GRADUATION_TARGET_MYRC = 50_000 ether;
    uint256 public constant MAX_CREATOR_INITIAL_BUY = 5_000 ether;
    uint256 public constant MIN_INSTANT_POOL_MYRC = 5_000 ether;
    uint256 public constant MAX_WALLET_OPENING_WINDOW = 50_000 ether;
    uint256 public constant MAX_LAUNCH_FEE_MYRC = 500 ether;
    address public constant DEAD_ADDRESS = address(0xdead);

    uint16 public constant BASE_FEE_BPS = 100; // 1.00%
    uint16 public constant ANTI_SNIPE_MAX_FEE_BPS = 500; // 5.00% at t=0
    uint256 public constant ANTI_SNIPE_DURATION = 60;
    uint16 public constant CREATOR_FEE_SHARE_BPS = 7_000; // 70% creator / 30% protocol of base fee
    uint256 public constant BPS_DENOMINATOR = 10_000;

    uint256 public launchFeeMyrc = 25 ether;

    struct QuoteConfig {
        bool enabled;
        bool complianceGated;
        uint8 decimals;
        string symbol;
        uint256 virtualQuote;
        uint256 graduationTarget;
        uint256 maxCreatorBuy;
        uint256 minInstantLiquidity;
        uint256 launchFee;
        uint256 maxLaunchFee;
    }

    struct LaunchInfo {
        address token;
        address quoteToken;
        address creator;
        address creatorFeeRecipient;
        string name;
        string symbol;
        string metadataURI;
        uint256 realQuote;
        uint256 virtualQuote;
        uint256 graduationTarget;
        uint256 tokensRemaining;
        uint256 volumeQuote;
        bool graduated;
        bool v3Instant;
        bool complianceGated;
        address graduatedPool;
        uint64 createdAt;
    }

    mapping(address => QuoteConfig) internal _quoteConfigs;
    address[] public supportedQuotes;
    mapping(address => bool) public isRegisteredQuote;

    mapping(address => LaunchInfo) internal _launches;
    mapping(address => mapping(address => uint256)) public claimableCreatorFeesByToken;
    mapping(address => mapping(address => uint256)) public openingWindowBought;
    address[] public allLaunches;

    event QuoteAssetConfigured(
        address indexed quoteToken,
        string symbol,
        bool enabled,
        bool complianceGated,
        uint256 graduationTarget
    );
    event QuoteAssetEnabledUpdated(address indexed quoteToken, bool enabled);
    event TokenLaunched(
        address indexed token,
        address indexed quoteToken,
        address indexed creator,
        address creatorFeeRecipient,
        string name,
        string symbol,
        string metadataURI,
        bool v3Instant
    );
    event CurveBought(
        address indexed token,
        address indexed buyer,
        uint256 quoteIn,
        uint256 tokensOut,
        uint256 feeQuote,
        uint256 creatorFeeQuote
    );
    event CurveSold(
        address indexed token,
        address indexed seller,
        uint256 tokensIn,
        uint256 quoteOut,
        uint256 feeQuote,
        uint256 creatorFeeQuote
    );
    event CreatorFeesClaimed(address indexed recipient, uint256 amountMyrc);
    event CreatorFeesClaimedByToken(address indexed recipient, address indexed quoteToken, uint256 amount);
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
        uint256 quoteLiquidity,
        uint256 tokenLiquidity,
        uint256 lockedLpShares
    );

    modifier ensureDeadline(uint256 deadline) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        _;
    }

    constructor(
        address _myrc,
        address _treasuryPrize,
        address _poolFactory,
        address _router,
        address _complianceRegistry
    ) {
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
        complianceRegistry = _complianceRegistry;

        _registerQuote(
            _myrc,
            true,
            false,
            18,
            "MYRC",
            VIRTUAL_MYRC,
            GRADUATION_TARGET_MYRC,
            MAX_CREATOR_INITIAL_BUY,
            MIN_INSTANT_POOL_MYRC,
            launchFeeMyrc,
            MAX_LAUNCH_FEE_MYRC
        );
    }

    function _requireCompliant(address account) internal view {
        require(IComplianceRegistry(complianceRegistry).isVerified(account), "COMPLIANCE_REQUIRED");
    }

    function _registerQuote(
        address quoteToken,
        bool enabled,
        bool complianceGated,
        uint8 decimals_,
        string memory symbol_,
        uint256 virtualQuote,
        uint256 graduationTarget,
        uint256 maxCreatorBuy,
        uint256 minInstantLiquidity,
        uint256 launchFee,
        uint256 maxLaunchFee
    ) internal {
        require(quoteToken != address(0), "ZERO_ADDRESS");
        require(decimals_ >= 6 && decimals_ <= 18, "INVALID_DECIMALS");
        require(bytes(symbol_).length > 0 && bytes(symbol_).length <= 16, "INVALID_SYMBOL");
        require(virtualQuote > 0 && graduationTarget >= virtualQuote, "INVALID_CURVE_PARAMS");
        require(maxCreatorBuy <= graduationTarget / 2, "INVALID_CREATOR_CAP");
        require(minInstantLiquidity > 0, "INVALID_MIN_LIQUIDITY");
        require(maxLaunchFee > 0 && launchFee <= maxLaunchFee, "INVALID_LAUNCH_FEE");
        if (complianceGated) {
            require(complianceRegistry != address(0), "ZERO_REGISTRY");
        }

        if (!isRegisteredQuote[quoteToken]) {
            isRegisteredQuote[quoteToken] = true;
            supportedQuotes.push(quoteToken);
        }

        _quoteConfigs[quoteToken] = QuoteConfig({
            enabled: enabled,
            complianceGated: complianceGated,
            decimals: decimals_,
            symbol: symbol_,
            virtualQuote: virtualQuote,
            graduationTarget: graduationTarget,
            maxCreatorBuy: maxCreatorBuy,
            minInstantLiquidity: minInstantLiquidity,
            launchFee: launchFee,
            maxLaunchFee: maxLaunchFee
        });

        if (quoteToken == myrc) {
            launchFeeMyrc = launchFee;
        }

        emit QuoteAssetConfigured(quoteToken, symbol_, enabled, complianceGated, graduationTarget);
    }

    /// @notice Owner registers or updates a whitelisted quote asset (stablecoin, RWA, or tokenized stock).
    ///         Existing active curves keep their immutable snapshotted parameters.
    function configureQuoteAsset(
        address quoteToken,
        bool enabled,
        bool complianceGated,
        uint8 decimals_,
        string calldata symbol_,
        uint256 virtualQuote,
        uint256 graduationTarget,
        uint256 maxCreatorBuy,
        uint256 minInstantLiquidity,
        uint256 launchFee,
        uint256 maxLaunchFee
    ) external onlyOwner {
        _registerQuote(
            quoteToken,
            enabled,
            complianceGated,
            decimals_,
            symbol_,
            virtualQuote,
            graduationTarget,
            maxCreatorBuy,
            minInstantLiquidity,
            launchFee,
            maxLaunchFee
        );
    }

    function setQuoteEnabled(address quoteToken, bool enabled) external onlyOwner {
        require(isRegisteredQuote[quoteToken], "QUOTE_NOT_REGISTERED");
        _quoteConfigs[quoteToken].enabled = enabled;
        emit QuoteAssetEnabledUpdated(quoteToken, enabled);
    }

    function setLaunchFee(uint256 newFeeMyrc) external onlyOwner {
        require(newFeeMyrc <= MAX_LAUNCH_FEE_MYRC, "FEE_TOO_HIGH");
        launchFeeMyrc = newFeeMyrc;
        _quoteConfigs[myrc].launchFee = newFeeMyrc;
        emit LaunchFeeUpdated(newFeeMyrc);
    }

    function getQuoteConfig(address quoteToken) external view returns (QuoteConfig memory) {
        return _quoteConfigs[quoteToken];
    }

    function getSupportedQuotes()
        external
        view
        returns (address[] memory quotes, QuoteConfig[] memory configs)
    {
        uint256 len = supportedQuotes.length;
        quotes = new address[](len);
        configs = new QuoteConfig[](len);
        for (uint256 i = 0; i < len; i++) {
            address q = supportedQuotes[i];
            quotes[i] = q;
            configs[i] = _quoteConfigs[q];
        }
    }

    function claimableCreatorFees(address account) external view returns (uint256) {
        return claimableCreatorFeesByToken[account][myrc];
    }

    function updateCreatorFeeRecipient(address token, address newRecipient) external {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "UPDATE_ON_GRADUATED_POOL");
        require(msg.sender == info.creatorFeeRecipient, "ONLY_CREATOR_RECIPIENT");
        require(newRecipient != address(0), "ZERO_ADDRESS");
        if (info.complianceGated) _requireCompliant(newRecipient);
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

    function getLaunches(uint256 offset, uint256 limit) external view returns (LaunchInfo[] memory) {
        return _getLaunches(offset, limit);
    }

    function getAllLaunches() external view returns (LaunchInfo[] memory) {
        return _getLaunches(0, 100);
    }

    function _getLaunches(uint256 offset, uint256 limit) internal view returns (LaunchInfo[] memory list) {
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

    function currentBuyFeeBps(address token) public view returns (uint256) {
        LaunchInfo storage info = _launches[token];
        if (info.token == address(0) || info.graduated) return BASE_FEE_BPS;
        uint256 elapsed = block.timestamp >= info.createdAt ? block.timestamp - info.createdAt : 0;
        if (elapsed >= ANTI_SNIPE_DURATION) return BASE_FEE_BPS;
        uint256 extra = ((ANTI_SNIPE_MAX_FEE_BPS - BASE_FEE_BPS) * (ANTI_SNIPE_DURATION - elapsed)) /
            ANTI_SNIPE_DURATION;
        return BASE_FEE_BPS + extra;
    }

    /// @notice Backward-compatible MYRC zero-upfront curve launch.
    function launchToken(string calldata name_, string calldata symbol_, string calldata metadataURI_)
        external
        nonReentrant
        returns (address token)
    {
        return _launchCurve(myrc, name_, symbol_, metadataURI_, msg.sender);
    }

    /// @notice Backward-compatible MYRC atomic launch + optional initial buy.
    function launchAndBuy(
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialBuyMyrc,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (address token, uint256 tokensBought) {
        return _launchAndBuyWithQuote(myrc, name_, symbol_, metadataURI_, feeRecipient_, initialBuyMyrc);
    }

    /// @notice V2.8 Multi-quote atomic bonding curve launch (supports MYRC, USDC, TEIZA, RWAs, and tokenized stocks).
    function launchAndBuyWithQuote(
        address quoteToken,
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialBuyQuote,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (address token, uint256 tokensBought) {
        return _launchAndBuyWithQuote(quoteToken, name_, symbol_, metadataURI_, feeRecipient_, initialBuyQuote);
    }

    function _launchAndBuyWithQuote(
        address quoteToken,
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialBuyQuote
    ) internal returns (address token, uint256 tokensBought) {
        QuoteConfig storage cfg = _quoteConfigs[quoteToken];
        require(cfg.enabled, "QUOTE_DISABLED");
        require(initialBuyQuote <= cfg.maxCreatorBuy, "EXCEEDS_CREATOR_CAP");
        address recipient = feeRecipient_ == address(0) ? msg.sender : feeRecipient_;
        if (cfg.complianceGated) {
            _requireCompliant(msg.sender);
            _requireCompliant(recipient);
        }
        token = _launchCurve(quoteToken, name_, symbol_, metadataURI_, recipient);
        if (initialBuyQuote > 0) {
            tokensBought = _buyCurve(_launches[token], msg.sender, msg.sender, initialBuyQuote, 1, true);
        }
    }

    /// @notice Backward-compatible MYRC V3 instant locked pool launch.
    function launchInstantPool(
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialMyrcLiquidity,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (address token, address poolAddr) {
        return _launchInstantPoolWithQuote(myrc, name_, symbol_, metadataURI_, feeRecipient_, initialMyrcLiquidity, deadline);
    }

    /// @notice V2.8 Multi-quote V3 instant locked pool launch (bypasses curve, LP locked permanently at 0xdead).
    function launchInstantPoolWithQuote(
        address quoteToken,
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialQuoteLiquidity,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (address token, address poolAddr) {
        return _launchInstantPoolWithQuote(
            quoteToken, name_, symbol_, metadataURI_, feeRecipient_, initialQuoteLiquidity, deadline
        );
    }

    function _validateLaunchMeta(
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_
    ) internal pure {
        require(bytes(name_).length > 0 && bytes(name_).length <= 48, "INVALID_NAME");
        require(bytes(symbol_).length > 0 && bytes(symbol_).length <= 12, "INVALID_SYMBOL");
        require(bytes(metadataURI_).length <= 280, "INVALID_METADATA");
    }

    function _swapApprove(address tokenAddr, address spender, uint256 amount) internal {
        SafeTransferLib.safeApprove(tokenAddr, spender, 0);
        if (amount > 0) SafeTransferLib.safeApprove(tokenAddr, spender, amount);
    }

    function _launchInstantPoolWithQuote(
        address quoteToken,
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_,
        uint256 initialQuoteLiquidity,
        uint256 deadline
    ) internal returns (address token, address poolAddr) {
        QuoteConfig storage cfg = _quoteConfigs[quoteToken];
        require(cfg.enabled, "QUOTE_DISABLED");
        _validateLaunchMeta(name_, symbol_, metadataURI_);
        require(initialQuoteLiquidity >= cfg.minInstantLiquidity, "BELOW_MIN_LIQUIDITY");

        address recipient = feeRecipient_ == address(0) ? msg.sender : feeRecipient_;
        if (cfg.complianceGated) {
            _requireCompliant(msg.sender);
            _requireCompliant(recipient);
        }

        _collectLaunchFee(quoteToken, cfg.launchFee, msg.sender);

        token = poolFactory.createLaunchToken(name_, symbol_, TOTAL_SUPPLY, address(this));

        uint256 recQuote = _pullExact(quoteToken, msg.sender, initialQuoteLiquidity);
        require(recQuote >= cfg.minInstantLiquidity, "BELOW_MIN_LIQUIDITY");

        poolAddr = poolFactory.createGraduatedPool(
            token, quoteToken, recipient, treasuryPrize, complianceRegistry, cfg.complianceGated
        );

        _swapApprove(token, poolAddr, TOTAL_SUPPLY);
        _swapApprove(quoteToken, poolAddr, recQuote);
        uint256 lockedShares = IGradPool(poolAddr).seedInitialLiquidity(TOTAL_SUPPLY, recQuote, deadline);
        _swapApprove(token, poolAddr, 0);
        _swapApprove(quoteToken, poolAddr, 0);

        LaunchInfo storage info = _launches[token];
        info.token = token;
        info.quoteToken = quoteToken;
        info.creator = msg.sender;
        info.creatorFeeRecipient = recipient;
        info.name = name_;
        info.symbol = symbol_;
        info.metadataURI = metadataURI_;
        info.virtualQuote = cfg.virtualQuote;
        info.graduationTarget = cfg.graduationTarget;
        info.graduated = true;
        info.v3Instant = true;
        info.complianceGated = cfg.complianceGated;
        info.graduatedPool = poolAddr;
        info.createdAt = uint64(block.timestamp);
        allLaunches.push(token);

        emit TokenLaunched(token, quoteToken, msg.sender, recipient, name_, symbol_, metadataURI_, true);
        emit TokenGraduated(token, poolAddr, recQuote, TOTAL_SUPPLY, lockedShares);
    }

    function quoteBuy(address token, uint256 quoteIn)
        public
        view
        returns (uint256 tokensOut, uint256 feeQuote)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        require(quoteIn > 0, "ZERO_INPUT");

        uint256 activeBps = currentBuyFeeBps(token);
        feeQuote = (quoteIn * activeBps + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        if (feeQuote >= quoteIn) return (0, feeQuote);
        uint256 netIn = quoteIn - feeQuote;
        uint256 remainingNetNeeded = info.graduationTarget - info.realQuote;
        if (netIn > remainingNetNeeded) {
            netIn = remainingNetNeeded;
            uint256 denom = BPS_DENOMINATOR - activeBps;
            uint256 usedGross = (netIn * BPS_DENOMINATOR + denom - 1) / denom;
            if (usedGross > quoteIn) usedGross = quoteIn;
            feeQuote = usedGross - netIn;
        }

        uint256 vQuote = info.virtualQuote + info.realQuote;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        tokensOut = FullMath.mulDiv(vTokens, netIn, vQuote + netIn);
        if (tokensOut > info.tokensRemaining) tokensOut = info.tokensRemaining;
    }

    function quoteSell(address token, uint256 tokensIn)
        public
        view
        returns (uint256 quoteOut, uint256 feeQuote)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        require(tokensIn > 0, "ZERO_INPUT");

        uint256 vQuote = info.virtualQuote + info.realQuote;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        uint256 grossOut = FullMath.mulDiv(vQuote, tokensIn, vTokens + tokensIn);
        if (grossOut > info.realQuote) grossOut = info.realQuote;

        feeQuote = (grossOut * BASE_FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        if (feeQuote >= grossOut) return (0, feeQuote);
        quoteOut = grossOut - feeQuote;
    }

    function buy(address token, uint256 quoteIn, uint256 minTokensOut, uint256 deadline)
        external
        nonReentrant
        ensureDeadline(deadline)
        returns (uint256 tokensOut)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        if (info.complianceGated) _requireCompliant(msg.sender);
        return _buyCurve(info, msg.sender, msg.sender, quoteIn, minTokensOut, false);
    }

    function _buildZapPath(address fromToken, address toToken) internal view returns (address[] memory path) {
        if (router.getPool(fromToken, toToken) != address(0)) {
            path = new address[](2);
            path[0] = fromToken;
            path[1] = toToken;
            return path;
        }
        if (
            fromToken != myrc &&
            toToken != myrc &&
            router.getPool(fromToken, myrc) != address(0) &&
            router.getPool(myrc, toToken) != address(0)
        ) {
            path = new address[](3);
            path[0] = fromToken;
            path[1] = myrc;
            path[2] = toToken;
            return path;
        }
        revert("NO_ZAP_ROUTE");
    }

    /// @notice Atomic 2-hop or 3-hop Zap: tokenIn -> quoteToken (via ProcureXRouter) -> curve or graduated pool.
    function buyWithToken(
        address tokenIn,
        address launchTokenAddr,
        uint256 amountIn,
        uint256 minQuoteFromZap,
        uint256 minTokensOut,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 tokensOut) {
        LaunchInfo storage info = _launches[launchTokenAddr];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        address qToken = info.quoteToken;
        require(tokenIn != address(0) && tokenIn != qToken, "USE_BUY_FOR_QUOTE");
        require(amountIn > 0, "ZERO_INPUT");
        require(minQuoteFromZap > 0, "ZERO_MIN_QUOTE");
        if (info.complianceGated) _requireCompliant(msg.sender);

        uint256 receivedIn = _pullExact(tokenIn, msg.sender, amountIn);

        address[] memory path = _buildZapPath(tokenIn, qToken);

        _swapApprove(tokenIn, address(router), receivedIn);

        uint256 qBefore = SafeTransferLib.balanceOf(qToken, address(this));
        router.swapExactIn(path, receivedIn, minQuoteFromZap, address(this), deadline);
        _swapApprove(tokenIn, address(router), 0);
        uint256 quoteReceived = SafeTransferLib.balanceOf(qToken, address(this)) - qBefore;
        require(quoteReceived >= minQuoteFromZap, "ZAP_SLIPPAGE");

        if (info.graduated) {
            _swapApprove(qToken, info.graduatedPool, quoteReceived);
            tokensOut = IGradPool(info.graduatedPool).swap(
                qToken, quoteReceived, minTokensOut, msg.sender, deadline
            );
            _swapApprove(qToken, info.graduatedPool, 0);
        } else {
            tokensOut = _buyCurveFromHeldQuote(info, msg.sender, quoteReceived, minTokensOut, false);
        }
    }

    function sell(address token, uint256 tokensIn, uint256 minQuoteOut, uint256 deadline)
        external
        nonReentrant
        ensureDeadline(deadline)
        returns (uint256 quoteOut)
    {
        LaunchInfo storage info = _launches[token];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        require(!info.graduated, "ALREADY_GRADUATED");
        require(tokensIn > 0, "ZERO_INPUT");
        if (info.complianceGated) _requireCompliant(msg.sender);

        uint256 receivedTokens = _pullExact(token, msg.sender, tokensIn);

        return _sellCurveFromHeldTokens(info, msg.sender, receivedTokens, minQuoteOut, msg.sender);
    }

    /// @notice Atomic 2-hop or 3-hop Reverse Zap: launch token -> quoteToken -> tokenOut in 1 tx.
    function sellToToken(
        address launchTokenAddr,
        address tokenOut,
        uint256 tokensIn,
        uint256 minTokenOut,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 amountOut) {
        LaunchInfo storage info = _launches[launchTokenAddr];
        require(info.token != address(0), "UNKNOWN_TOKEN");
        address qToken = info.quoteToken;
        require(tokenOut != address(0) && tokenOut != qToken, "USE_SELL_FOR_QUOTE");
        require(tokensIn > 0, "ZERO_INPUT");
        if (info.complianceGated) _requireCompliant(msg.sender);

        address[] memory path = _buildZapPath(qToken, tokenOut);

        uint256 receivedTokens = _pullExact(launchTokenAddr, msg.sender, tokensIn);

        uint256 quoteOut;
        if (info.graduated) {
            uint256 qBefore = SafeTransferLib.balanceOf(qToken, address(this));
            _swapApprove(launchTokenAddr, info.graduatedPool, receivedTokens);
            IGradPool(info.graduatedPool).swap(launchTokenAddr, receivedTokens, 1, address(this), deadline);
            _swapApprove(launchTokenAddr, info.graduatedPool, 0);
            quoteOut = SafeTransferLib.balanceOf(qToken, address(this)) - qBefore;
        } else {
            quoteOut = _sellCurveFromHeldTokens(info, msg.sender, receivedTokens, 1, address(this));
        }
        require(quoteOut > 0, "ZERO_ZAP_OUTPUT");

        _swapApprove(qToken, address(router), quoteOut);

        amountOut = router.swapExactIn(path, quoteOut, minTokenOut, msg.sender, deadline);
        _swapApprove(qToken, address(router), 0);
    }

    function _sellCurveFromHeldTokens(
        LaunchInfo storage info,
        address seller,
        uint256 receivedTokens,
        uint256 minQuoteOut,
        address quoteRecipient
    ) internal returns (uint256 quoteOut) {
        address qToken = info.quoteToken;
        uint256 vQuote = info.virtualQuote + info.realQuote;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        uint256 grossOut = FullMath.mulDiv(vQuote, receivedTokens, vTokens + receivedTokens);
        if (grossOut > info.realQuote) grossOut = info.realQuote;
        require(grossOut > 0, "INSUFFICIENT_QUOTE_RESERVE");

        uint256 feeQuote = (grossOut * BASE_FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        require(grossOut > feeQuote, "DUST_OUTPUT");
        quoteOut = grossOut - feeQuote;
        require(quoteOut >= minQuoteOut, "SLIPPAGE_EXCEEDED");

        info.realQuote -= grossOut;
        info.tokensRemaining += receivedTokens;
        info.volumeQuote += grossOut;

        uint256 cFee = (feeQuote * CREATOR_FEE_SHARE_BPS) / BPS_DENOMINATOR;
        uint256 pFee = feeQuote - cFee;
        claimableCreatorFeesByToken[info.creatorFeeRecipient][qToken] += cFee;

        SafeTransferLib.safeTransfer(qToken, treasuryPrize, pFee);
        if (quoteRecipient != address(this)) {
            SafeTransferLib.safeTransfer(qToken, quoteRecipient, quoteOut);
        }

        emit CurveSold(info.token, seller, receivedTokens, quoteOut, feeQuote, cFee);
    }

    function _collectLaunchFee(address quoteToken, uint256 fee, address payer) internal {
        if (fee == 0) return;
        uint256 balBefore = SafeTransferLib.balanceOf(quoteToken, address(this));
        SafeTransferLib.safeTransferFrom(quoteToken, payer, address(this), fee);
        uint256 rec = SafeTransferLib.balanceOf(quoteToken, address(this)) - balBefore;
        require(rec >= fee, "INSUFFICIENT_LAUNCH_FEE");
        SafeTransferLib.safeTransfer(quoteToken, treasuryPrize, rec);
    }

    function claimCreatorFees() external nonReentrant returns (uint256 amt) {
        return _claimCreatorFeesFor(myrc);
    }

    function claimCreatorFeesFor(address quoteToken) external nonReentrant returns (uint256 amt) {
        require(isRegisteredQuote[quoteToken], "QUOTE_NOT_REGISTERED");
        return _claimCreatorFeesFor(quoteToken);
    }

    function _claimCreatorFeesFor(address quoteToken) internal returns (uint256 amt) {
        if (_quoteConfigs[quoteToken].complianceGated) _requireCompliant(msg.sender);
        amt = claimableCreatorFeesByToken[msg.sender][quoteToken];
        require(amt > 0, "NO_FEES");
        claimableCreatorFeesByToken[msg.sender][quoteToken] = 0;
        SafeTransferLib.safeTransfer(quoteToken, msg.sender, amt);
        emit CreatorFeesClaimedByToken(msg.sender, quoteToken, amt);
        if (quoteToken == myrc) {
            emit CreatorFeesClaimed(msg.sender, amt);
        }
    }

    function _pullExact(address tokenAddr, address from, uint256 amount) internal returns (uint256 rec) {
        uint256 balBefore = SafeTransferLib.balanceOf(tokenAddr, address(this));
        SafeTransferLib.safeTransferFrom(tokenAddr, from, address(this), amount);
        rec = SafeTransferLib.balanceOf(tokenAddr, address(this)) - balBefore;
        require(rec > 0, "ZERO_RECEIVED");
    }

    function _launchCurve(
        address quoteToken,
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address feeRecipient_
    ) internal returns (address token) {
        QuoteConfig storage cfg = _quoteConfigs[quoteToken];
        require(cfg.enabled, "QUOTE_DISABLED");
        _validateLaunchMeta(name_, symbol_, metadataURI_);
        if (cfg.complianceGated) {
            _requireCompliant(msg.sender);
            _requireCompliant(feeRecipient_);
        }

        _collectLaunchFee(quoteToken, cfg.launchFee, msg.sender);

        token = poolFactory.createLaunchToken(name_, symbol_, TOTAL_SUPPLY, address(this));
        LaunchInfo storage info = _launches[token];
        info.token = token;
        info.quoteToken = quoteToken;
        info.creator = msg.sender;
        info.creatorFeeRecipient = feeRecipient_;
        info.name = name_;
        info.symbol = symbol_;
        info.metadataURI = metadataURI_;
        info.virtualQuote = cfg.virtualQuote;
        info.graduationTarget = cfg.graduationTarget;
        info.tokensRemaining = CURVE_SUPPLY;
        info.complianceGated = cfg.complianceGated;
        info.createdAt = uint64(block.timestamp);
        allLaunches.push(token);

        emit TokenLaunched(token, quoteToken, msg.sender, feeRecipient_, name_, symbol_, metadataURI_, false);
    }

    function _buyCurve(
        LaunchInfo storage info,
        address payer,
        address recipient,
        uint256 quoteIn,
        uint256 minTokensOut,
        bool exemptAntiSnipe
    ) internal returns (uint256 tokensOut) {
        require(quoteIn > 0, "ZERO_INPUT");
        uint256 receivedIn = _pullExact(info.quoteToken, payer, quoteIn);
        return _buyCurveFromHeldQuote(info, recipient, receivedIn, minTokensOut, exemptAntiSnipe);
    }

    function _buyCurveFromHeldQuote(
        LaunchInfo storage info,
        address recipient,
        uint256 receivedIn,
        uint256 minTokensOut,
        bool exemptAntiSnipe
    ) internal returns (uint256 tokensOut) {
        address qToken = info.quoteToken;
        uint256 activeBps = exemptAntiSnipe ? BASE_FEE_BPS : currentBuyFeeBps(info.token);
        uint256 feeQuote = (receivedIn * activeBps + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        require(receivedIn > feeQuote, "DUST_INPUT");
        uint256 netIn = receivedIn - feeQuote;
        uint256 usedGross = receivedIn;
        uint256 refundQuote = 0;

        uint256 remainingNetNeeded = info.graduationTarget - info.realQuote;
        if (netIn > remainingNetNeeded) {
            netIn = remainingNetNeeded;
            uint256 denom = BPS_DENOMINATOR - activeBps;
            usedGross = (netIn * BPS_DENOMINATOR + denom - 1) / denom;
            if (usedGross > receivedIn) usedGross = receivedIn;
            feeQuote = usedGross - netIn;
            refundQuote = receivedIn - usedGross;
        }

        uint256 vQuote = info.virtualQuote + info.realQuote;
        uint256 vTokens = info.tokensRemaining + LP_RESERVE_SUPPLY;
        tokensOut = FullMath.mulDiv(vTokens, netIn, vQuote + netIn);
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

        info.realQuote += netIn;
        info.tokensRemaining -= tokensOut;
        info.volumeQuote += usedGross;

        uint256 baseFee = (usedGross * BASE_FEE_BPS) / BPS_DENOMINATOR;
        if (baseFee > feeQuote) baseFee = feeQuote;
        uint256 cFee = (baseFee * CREATOR_FEE_SHARE_BPS) / BPS_DENOMINATOR;
        uint256 pFee = feeQuote - cFee;

        claimableCreatorFeesByToken[info.creatorFeeRecipient][qToken] += cFee;
        SafeTransferLib.safeTransfer(qToken, treasuryPrize, pFee);
        SafeTransferLib.safeTransfer(info.token, recipient, tokensOut);
        if (refundQuote > 0) {
            SafeTransferLib.safeTransfer(qToken, recipient, refundQuote);
        }

        emit CurveBought(info.token, recipient, usedGross, tokensOut, feeQuote, cFee);

        if (info.realQuote >= info.graduationTarget) {
            _graduate(info);
        }
    }

    function _graduate(LaunchInfo storage info) internal {
        address qToken = info.quoteToken;
        uint256 quoteLiq = info.realQuote;
        uint256 totalHeldTokens = LP_RESERVE_SUPPLY + info.tokensRemaining;
        uint256 tokenLiq = FullMath.mulDiv(totalHeldTokens, quoteLiq, info.virtualQuote + quoteLiq);
        uint256 burnTokens = totalHeldTokens - tokenLiq;
        address tokenAddr = info.token;
        address creatorRec = info.creatorFeeRecipient;
        bool gated = info.complianceGated;

        info.graduated = true;
        info.realQuote = 0;
        info.tokensRemaining = 0;

        if (burnTokens > 0) {
            SafeTransferLib.safeTransfer(tokenAddr, DEAD_ADDRESS, burnTokens);
            emit TokenGraduatedBurn(tokenAddr, burnTokens);
        }

        address poolAddr = poolFactory.createGraduatedPool(
            tokenAddr, qToken, creatorRec, treasuryPrize, complianceRegistry, gated
        );
        info.graduatedPool = poolAddr;

        _swapApprove(tokenAddr, poolAddr, tokenLiq);
        _swapApprove(qToken, poolAddr, quoteLiq);

        uint256 lockedShares = IGradPool(poolAddr).seedInitialLiquidity(tokenLiq, quoteLiq, block.timestamp);

        _swapApprove(tokenAddr, poolAddr, 0);
        _swapApprove(qToken, poolAddr, 0);

        emit TokenGraduated(tokenAddr, poolAddr, quoteLiq, tokenLiq, lockedShares);
    }
}
