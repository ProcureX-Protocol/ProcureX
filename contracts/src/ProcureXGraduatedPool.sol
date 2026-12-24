// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IComplianceRegistry} from "./ComplianceRegistry.sol";
import {FullMath, Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

/// @title ProcureXGraduatedPool
/// @notice V2.8 multi-quote constant-product pool with a strict QUOTE-ONLY fee hook.
///         - Creators earn 70% of swap fees strictly in the paired quote asset (MYRC, USDC, TEIZA, RWA, or Stock)
///         - Protocol earns 30% of swap fees in the quote asset -> ProcureXTreasuryAndPrize
///         - Optional ERC-3643 / SSDID compliance gating for regulated RWA and tokenized stock pairings
///         - 100% of initial LP shares permanently locked at 0xdead on graduation / V3 instant launch
contract ProcureXGraduatedPool is Ownable2Step, ReentrancyGuard {
    address public immutable token;
    address public immutable myrc; // quote asset (kept named `myrc` for ABI backward compatibility)
    address public creatorFeeRecipient;
    address public immutable treasuryPrize;
    address public immutable launchpad;
    address public immutable complianceRegistry;
    bool public immutable complianceGated;

    uint16 public constant FEE_BPS = 100; // 1.00% quote-only fee
    uint16 public constant CREATOR_FEE_SHARE_BPS = 7_000; // 70% creator / 30% protocol
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MINIMUM_LIQUIDITY = 1_000;
    address public constant DEAD_ADDRESS = address(0xdead);

    uint256 public reserveToken;
    uint256 public reserveMyrc;
    uint256 public totalShares;
    mapping(address => uint256) public shares;

    // Strictly isolated from LP reserves
    uint256 public creatorFeesMyrc;
    uint256 public protocolFeesMyrc;
    uint256 public totalCreatorFeesClaimed;
    uint256 public totalProtocolFeesCollected;

    event LiquiditySeeded(uint256 tokenAmount, uint256 myrcAmount, uint256 lockedShares);
    event Swapped(
        address indexed trader,
        address indexed recipient,
        address indexed tokenIn,
        uint256 amountIn,
        uint256 amountOut,
        uint256 feeMyrc,
        uint256 creatorFeeMyrc,
        uint256 protocolFeeMyrc
    );
    event CreatorFeesClaimed(address indexed recipient, uint256 amountMyrc);
    event CreatorFeeRecipientUpdated(address indexed previousRecipient, address indexed newRecipient);
    event ProtocolFeesCollected(address indexed recipient, uint256 amountMyrc);
    event LiquidityAdded(
        address indexed provider,
        address indexed recipient,
        uint256 tokenAmount,
        uint256 myrcAmount,
        uint256 mintedShares
    );
    event LiquidityRemoved(
        address indexed provider,
        address indexed recipient,
        uint256 shareAmount,
        uint256 tokenAmount,
        uint256 myrcAmount
    );
    event Skimmed(address indexed to, uint256 excessToken, uint256 excessMyrc);

    modifier ensureDeadline(uint256 deadline) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        _;
    }

    constructor(
        address _token,
        address _quoteToken,
        address _creatorFeeRecipient,
        address _treasuryPrize,
        address _launchpad,
        address _initialOwner,
        address _complianceRegistry,
        bool _complianceGated
    ) {
        require(
            _token != address(0) &&
                _quoteToken != address(0) &&
                _token != _quoteToken &&
                _creatorFeeRecipient != address(0) &&
                _treasuryPrize != address(0) &&
                _launchpad != address(0) &&
                _initialOwner != address(0),
            "INVALID_PARAMS"
        );
        if (_complianceGated) {
            require(_complianceRegistry != address(0), "ZERO_REGISTRY");
        }
        token = _token;
        myrc = _quoteToken;
        creatorFeeRecipient = _creatorFeeRecipient;
        treasuryPrize = _treasuryPrize;
        launchpad = _launchpad;
        complianceRegistry = _complianceRegistry;
        complianceGated = _complianceGated;
        if (_initialOwner != msg.sender) {
            owner = _initialOwner;
            emit OwnershipTransferred(msg.sender, _initialOwner);
        }
    }

    function quoteToken() external view returns (address) {
        return myrc;
    }

    function _requireCompliant(address account) internal view {
        if (complianceGated) {
            require(IComplianceRegistry(complianceRegistry).isVerified(account), "COMPLIANCE_REQUIRED");
        }
    }

    function getReserves() external view returns (uint256, uint256) {
        return (reserveToken, reserveMyrc);
    }

    /// @notice One-time initial seeding with 100% LP permanently locked at DEAD_ADDRESS (rug-proof).
    function seedInitialLiquidity(
        uint256 tokenAmount,
        uint256 myrcAmount,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 lockedShares) {
        require(msg.sender == launchpad, "ONLY_LAUNCHPAD");
        require(totalShares == 0, "ALREADY_SEEDED");
        require(tokenAmount > 0 && myrcAmount > 0, "ZERO_AMOUNT");

        uint256 balTBefore = SafeTransferLib.balanceOf(token, address(this));
        uint256 balMBefore = SafeTransferLib.balanceOf(myrc, address(this));
        SafeTransferLib.safeTransferFrom(token, msg.sender, address(this), tokenAmount);
        SafeTransferLib.safeTransferFrom(myrc, msg.sender, address(this), myrcAmount);
        uint256 recT = SafeTransferLib.balanceOf(token, address(this)) - balTBefore;
        uint256 recM = SafeTransferLib.balanceOf(myrc, address(this)) - balMBefore;

        uint256 liq = FullMath.sqrt(recT * recM);
        require(liq > MINIMUM_LIQUIDITY, "INSUFFICIENT_LIQUIDITY");

        shares[DEAD_ADDRESS] = liq;
        totalShares = liq;
        reserveToken = recT;
        reserveMyrc = recM;
        lockedShares = liq;

        emit LiquiditySeeded(recT, recM, lockedShares);
    }

    /// @notice Exact quote matching execution math (fees always charged strictly in MYRC).
    function quoteOut(address tokenIn, uint256 amountIn)
        public
        view
        returns (uint256 amountOut, uint256 feeMyrc)
    {
        require(tokenIn == token || tokenIn == myrc, "INVALID_TOKEN");
        require(amountIn > 0, "ZERO_INPUT");
        require(reserveToken > 0 && reserveMyrc > 0, "EMPTY_RESERVES");

        if (tokenIn == myrc) {
            feeMyrc = (amountIn * FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
            if (feeMyrc >= amountIn) return (0, feeMyrc);
            uint256 netMyrcIn = amountIn - feeMyrc;
            amountOut = FullMath.mulDiv(reserveToken, netMyrcIn, reserveMyrc + netMyrcIn);
        } else {
            uint256 grossMyrcOut = FullMath.mulDiv(reserveMyrc, amountIn, reserveToken + amountIn);
            feeMyrc = (grossMyrcOut * FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
            if (feeMyrc >= grossMyrcOut) return (0, feeMyrc);
            amountOut = grossMyrcOut - feeMyrc;
        }
    }

    function swap(
        address tokenIn,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 amountOut) {
        require(recipient != address(0), "ZERO_RECIPIENT");
        require(tokenIn == token || tokenIn == myrc, "INVALID_TOKEN");
        require(amountIn > 0, "ZERO_INPUT");
        require(reserveToken > 0 && reserveMyrc > 0, "EMPTY_RESERVES");
        if (msg.sender != launchpad) _requireCompliant(msg.sender);
        if (recipient != launchpad) _requireCompliant(recipient);

        uint256 oldT = reserveToken;
        uint256 oldM = reserveMyrc;

        uint256 balInBefore = SafeTransferLib.balanceOf(tokenIn, address(this));
        SafeTransferLib.safeTransferFrom(tokenIn, msg.sender, address(this), amountIn);
        uint256 receivedIn = SafeTransferLib.balanceOf(tokenIn, address(this)) - balInBefore;
        require(receivedIn > 0, "ZERO_RECEIVED");

        uint256 feeMyrc;
        uint256 cFee;
        uint256 pFee;
        uint256 newT;
        uint256 newM;
        address tokenOut;

        if (tokenIn == myrc) {
            // Buy token with MYRC: take 1% quote fee upfront
            tokenOut = token;
            feeMyrc = (receivedIn * FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
            require(receivedIn > feeMyrc, "DUST_INPUT");
            uint256 netMyrcIn = receivedIn - feeMyrc;

            amountOut = FullMath.mulDiv(oldT, netMyrcIn, oldM + netMyrcIn);
            require(amountOut > 0 && amountOut < oldT, "INSUFFICIENT_OUTPUT");
            require(amountOut >= minAmountOut, "SLIPPAGE_EXCEEDED");

            cFee = (feeMyrc * CREATOR_FEE_SHARE_BPS) / BPS_DENOMINATOR;
            pFee = feeMyrc - cFee;
            creatorFeesMyrc += cFee;
            protocolFeesMyrc += pFee;

            newT = oldT - amountOut;
            newM = oldM + netMyrcIn;
        } else {
            // Sell token for MYRC: deduct 1% quote fee from gross MYRC output
            tokenOut = myrc;
            uint256 grossMyrcOut = FullMath.mulDiv(oldM, receivedIn, oldT + receivedIn);
            feeMyrc = (grossMyrcOut * FEE_BPS + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
            require(grossMyrcOut > feeMyrc && grossMyrcOut < oldM, "DUST_OUTPUT");
            amountOut = grossMyrcOut - feeMyrc;
            require(amountOut > 0 && amountOut >= minAmountOut, "SLIPPAGE_EXCEEDED");

            cFee = (feeMyrc * CREATOR_FEE_SHARE_BPS) / BPS_DENOMINATOR;
            pFee = feeMyrc - cFee;
            creatorFeesMyrc += cFee;
            protocolFeesMyrc += pFee;

            newT = oldT + receivedIn;
            newM = oldM - grossMyrcOut;
        }

        // Strict constant-product invariant check (overflow-safe)
        require(FullMath.mulDiv(newT, newM, oldT) >= oldM, "INVARIANT_VIOLATION");

        reserveToken = newT;
        reserveMyrc = newM;

        SafeTransferLib.safeTransfer(tokenOut, recipient, amountOut);

        emit Swapped(msg.sender, recipient, tokenIn, receivedIn, amountOut, feeMyrc, cFee, pFee);
    }

    /// @notice Allows the current creatorFeeRecipient to rotate their fee wallet (e.g. to a multisig).
    function updateCreatorFeeRecipient(address newRecipient) external {
        require(msg.sender == creatorFeeRecipient, "ONLY_CREATOR_RECIPIENT");
        require(newRecipient != address(0), "ZERO_ADDRESS");
        _requireCompliant(newRecipient);
        address prev = creatorFeeRecipient;
        creatorFeeRecipient = newRecipient;
        emit CreatorFeeRecipientUpdated(prev, newRecipient);
    }

    /// @notice Permissionless post-graduation LP addition (initial LP at 0xdead remains permanently locked).
    function addLiquidity(
        uint256 tokenDesired,
        uint256 myrcDesired,
        uint256 minToken,
        uint256 minMyrc,
        address recipient,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 amtT, uint256 amtM, uint256 minted) {
        require(totalShares > 0, "NOT_SEEDED");
        require(recipient != address(0), "ZERO_RECIPIENT");
        require(tokenDesired > 0 && myrcDesired > 0, "ZERO_AMOUNT");
        _requireCompliant(msg.sender);
        _requireCompliant(recipient);

        uint256 optimalM = FullMath.mulDiv(tokenDesired, reserveMyrc, reserveToken);
        if (optimalM <= myrcDesired) {
            amtT = tokenDesired;
            amtM = optimalM;
        } else {
            amtT = FullMath.mulDiv(myrcDesired, reserveToken, reserveMyrc);
            amtM = myrcDesired;
        }
        require(amtT >= minToken && amtM >= minMyrc && amtT > 0 && amtM > 0, "SLIPPAGE_EXCEEDED");

        uint256 balTBefore = SafeTransferLib.balanceOf(token, address(this));
        uint256 balMBefore = SafeTransferLib.balanceOf(myrc, address(this));
        SafeTransferLib.safeTransferFrom(token, msg.sender, address(this), amtT);
        SafeTransferLib.safeTransferFrom(myrc, msg.sender, address(this), amtM);
        uint256 recT = SafeTransferLib.balanceOf(token, address(this)) - balTBefore;
        uint256 recM = SafeTransferLib.balanceOf(myrc, address(this)) - balMBefore;

        uint256 sT = FullMath.mulDiv(recT, totalShares, reserveToken);
        uint256 sM = FullMath.mulDiv(recM, totalShares, reserveMyrc);
        minted = sT < sM ? sT : sM;
        require(minted > 0, "INSUFFICIENT_SHARES");

        reserveToken += recT;
        reserveMyrc += recM;
        totalShares += minted;
        shares[recipient] += minted;

        emit LiquidityAdded(msg.sender, recipient, recT, recM, minted);
    }

    /// @notice Withdraws community-added LP shares (creator/protocol fees remain strictly isolated).
    function removeLiquidity(
        uint256 shareAmount,
        uint256 minToken,
        uint256 minMyrc,
        address recipient,
        uint256 deadline
    ) external nonReentrant ensureDeadline(deadline) returns (uint256 amtT, uint256 amtM) {
        require(recipient != address(0), "ZERO_RECIPIENT");
        require(shareAmount > 0, "ZERO_AMOUNT");
        require(shares[msg.sender] >= shareAmount, "INSUFFICIENT_SHARES");
        _requireCompliant(msg.sender);
        _requireCompliant(recipient);

        amtT = FullMath.mulDiv(shareAmount, reserveToken, totalShares);
        amtM = FullMath.mulDiv(shareAmount, reserveMyrc, totalShares);
        require(amtT >= minToken && amtM >= minMyrc && amtT > 0 && amtM > 0, "SLIPPAGE_EXCEEDED");

        shares[msg.sender] -= shareAmount;
        totalShares -= shareAmount;
        reserveToken -= amtT;
        reserveMyrc -= amtM;

        SafeTransferLib.safeTransfer(token, recipient, amtT);
        SafeTransferLib.safeTransfer(myrc, recipient, amtM);

        emit LiquidityRemoved(msg.sender, recipient, shareAmount, amtT, amtM);
    }

    /// @notice Pays creator's accrued MYRC fees strictly to creatorFeeRecipient.
    function claimCreatorFees() external nonReentrant returns (uint256 amt) {
        amt = creatorFeesMyrc;
        require(amt > 0, "NO_FEES");
        creatorFeesMyrc = 0;
        totalCreatorFeesClaimed += amt;
        SafeTransferLib.safeTransfer(myrc, creatorFeeRecipient, amt);
        emit CreatorFeesClaimed(creatorFeeRecipient, amt);
    }

    /// @notice Sweeps protocol's 30% MYRC fee share to ProcureXTreasuryAndPrize (60/40 split).
    function collectProtocolFees() external nonReentrant returns (uint256 amt) {
        amt = protocolFeesMyrc;
        require(amt > 0, "NO_FEES");
        protocolFeesMyrc = 0;
        totalProtocolFeesCollected += amt;
        SafeTransferLib.safeTransfer(myrc, treasuryPrize, amt);
        emit ProtocolFeesCollected(treasuryPrize, amt);
    }

    /// @notice Recovers ONLY accidental excess tokens beyond reserves + accrued creator/protocol fees.
    function skim(address to) external onlyOwner nonReentrant returns (uint256 excessT, uint256 excessM) {
        require(to != address(0), "ZERO_ADDRESS");
        uint256 balT = SafeTransferLib.balanceOf(token, address(this));
        uint256 balM = SafeTransferLib.balanceOf(myrc, address(this));
        uint256 accountedM = reserveMyrc + creatorFeesMyrc + protocolFeesMyrc;

        if (balT > reserveToken) {
            excessT = balT - reserveToken;
            SafeTransferLib.safeTransfer(token, to, excessT);
        }
        if (balM > accountedM) {
            excessM = balM - accountedM;
            SafeTransferLib.safeTransfer(myrc, to, excessM);
        }
        emit Skimmed(to, excessT, excessM);
    }
}
