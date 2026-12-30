// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IComplianceRegistry} from "./ComplianceRegistry.sol";
import {FullMath, Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

/// @title SwiezPool (V2)
/// @notice Hardened dual-curve, dual-mode AMM with on-chain protocol revenue sharing.
///         Curves:
///         - Constant-product (x * y = k) for volatile pairs (TEIZA/MYRC, SUKUK/MYRC, XAUm/MYRC)
///         - Normalized 2-asset StableSwap FX curve (amplification A) for FX stable pairs (MYRC/USDC, MYRC/USDT)
///         Protections:
///         - MINIMUM_LIQUIDITY lock (anti-inflation)
///         - ReentrancyGuard + Ownable2Step + SafeTransferLib + FullMath (512-bit mulDiv)
///         - Isolated protocolFeesA/B (never commingled with LP reserves) + skim() safety
///         - addLiquidityFor & swapFor enforce ERC-3643/SSDID compliance on BOTH trader & recipient
///         - Round-up fees (anti-dust) + exact post-swap invariant verification (D_new >= D_old / k_new >= k_old)
contract SwiezPool is Ownable2Step, ReentrancyGuard {
    address public immutable tokenA;
    address public immutable tokenB;
    uint16 public immutable feeBps; // e.g. 5 = 0.05% FX rail, 30 = 0.30% standard
    bool public immutable complianceRequired;
    IComplianceRegistry public immutable registry;

    // Curve configuration
    bool public immutable isStableFX;
    uint256 public immutable ampA; // Amplification factor (e.g. 50 for MYRC/USDC FX)
    uint256 public scaleA; // Multiplies raw tokenA -> 18-decimal normalized USD value (scaled by 1e18)
    uint256 public scaleB; // Multiplies raw tokenB -> 18-decimal normalized USD value (scaled by 1e18)
    uint256 public lastScaleUpdateAt;

    address public router;
    address public feeRecipient;
    uint16 public protocolFeeShareBps = 2_000; // 20% of swap fee -> protocol, 80% -> LPs
    uint16 public constant MAX_PROTOCOL_FEE_SHARE_BPS = 2_500; // Hard cap: 25%

    uint256 public reserveA;
    uint256 public reserveB;
    uint256 public protocolFeesA;
    uint256 public protocolFeesB;

    uint256 public totalShares;
    mapping(address => uint256) public shares;

    uint256 public constant MINIMUM_LIQUIDITY = 1_000;
    address public constant DEAD_ADDRESS = address(0xdead);
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 private constant SCALE_UNIT = 1e18;

    event RouterSet(address indexed router);
    event FeeRecipientUpdated(address indexed previousRecipient, address indexed newRecipient);
    event ProtocolFeeShareUpdated(uint16 newShareBps);
    event FxScaleUpdated(uint256 newScaleA, uint256 newScaleB);
    event ProtocolFeesCollected(address indexed recipient, uint256 amountA, uint256 amountB);
    event Skimmed(address indexed to, uint256 excessA, uint256 excessB);
    event LiquidityAdded(
        address indexed provider,
        address indexed recipient,
        uint256 amountA,
        uint256 amountB,
        uint256 mintedShares
    );
    event LiquidityRemoved(
        address indexed provider,
        address indexed recipient,
        uint256 amountA,
        uint256 amountB,
        uint256 burnedShares
    );
    event Swapped(
        address indexed trader,
        address indexed recipient,
        address indexed tokenIn,
        uint256 amountIn,
        uint256 amountOut,
        uint256 feeAmount,
        uint256 protocolFeeAmount
    );

    modifier ensureDeadline(uint256 deadline) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        _;
    }

    modifier checkCompliance(address account) {
        if (complianceRequired) {
            require(address(registry) != address(0) && registry.isVerified(account), "SSDID_REQUIRED");
        }
        _;
    }

    /// @param _isStableFX True for Curve-style StableSwap FX pool, false for constant-product.
    /// @param _ampA Amplification factor for StableSwap (e.g. 50). Ignored if !_isStableFX.
    /// @param _scaleA Factor converting raw tokenA -> 1e18 USD units (divided by 1e18). Ignored if !_isStableFX.
    /// @param _scaleB Factor converting raw tokenB -> 1e18 USD units (divided by 1e18). Ignored if !_isStableFX.
    constructor(
        address _tokenA,
        address _tokenB,
        uint16 _feeBps,
        bool _complianceRequired,
        address _registry,
        bool _isStableFX,
        uint256 _ampA,
        uint256 _scaleA,
        uint256 _scaleB
    ) {
        require(_tokenA != _tokenB && _tokenA != address(0) && _tokenB != address(0), "INVALID_PAIR");
        require(_feeBps <= 100, "FEE_TOO_HIGH");
        if (_complianceRequired) {
            require(_registry != address(0), "ZERO_REGISTRY");
        }
        if (_isStableFX) {
            require(_ampA >= 1 && _ampA <= 5_000, "INVALID_AMP");
            require(_scaleA > 0 && _scaleB > 0, "INVALID_SCALE");
        }
        tokenA = _tokenA;
        tokenB = _tokenB;
        feeBps = _feeBps;
        complianceRequired = _complianceRequired;
        registry = IComplianceRegistry(_registry);
        isStableFX = _isStableFX;
        ampA = _isStableFX ? _ampA : 0;
        scaleA = _isStableFX ? _scaleA : SCALE_UNIT;
        scaleB = _isStableFX ? _scaleB : SCALE_UNIT;
    }

    function setRouter(address _router) external onlyOwner {
        require(router == address(0), "ROUTER_ALREADY_SET");
        require(_router != address(0), "ZERO_ADDRESS");
        router = _router;
        emit RouterSet(_router);
    }

    function setFeeRecipient(address _feeRecipient) external onlyOwner {
        require(_feeRecipient != address(0), "ZERO_ADDRESS");
        emit FeeRecipientUpdated(feeRecipient, _feeRecipient);
        feeRecipient = _feeRecipient;
    }

    function setProtocolFeeShare(uint16 _shareBps) external onlyOwner {
        require(_shareBps <= MAX_PROTOCOL_FEE_SHARE_BPS, "SHARE_TOO_HIGH");
        protocolFeeShareBps = _shareBps;
        emit ProtocolFeeShareUpdated(_shareBps);
    }

    /// @notice Bounded, rate-limited StableSwap FX peg update (max +/-5% per step, 1h cooldown).
    function setFxScale(uint256 newScaleA, uint256 newScaleB) external onlyOwner {
        require(isStableFX, "NOT_STABLE_FX");
        require(newScaleA > 0 && newScaleB > 0, "INVALID_SCALE");
        require(block.timestamp >= lastScaleUpdateAt + 1 hours, "SCALE_COOLDOWN");
        uint256 oldA = scaleA;
        uint256 oldB = scaleB;
        require(
            newScaleA * 100 >= oldA * 95 && newScaleA * 100 <= oldA * 105 &&
            newScaleB * 100 >= oldB * 95 && newScaleB * 100 <= oldB * 105,
            "SCALE_STEP_TOO_LARGE"
        );
        scaleA = newScaleA;
        scaleB = newScaleB;
        lastScaleUpdateAt = block.timestamp;
        emit FxScaleUpdated(newScaleA, newScaleB);
    }

    /// @notice Transfers accrued protocol revenue (strictly separated from LP reserves) to feeRecipient.
    function collectProtocolFees() external nonReentrant returns (uint256 amtA, uint256 amtB) {
        address recipient = feeRecipient;
        require(recipient != address(0), "NO_FEE_RECIPIENT");
        amtA = protocolFeesA;
        amtB = protocolFeesB;
        if (amtA > 0) {
            protocolFeesA = 0;
            SafeTransferLib.safeTransfer(tokenA, recipient, amtA);
        }
        if (amtB > 0) {
            protocolFeesB = 0;
            SafeTransferLib.safeTransfer(tokenB, recipient, amtB);
        }
        emit ProtocolFeesCollected(recipient, amtA, amtB);
    }

    /// @notice Recovers ONLY accidental excess tokens beyond tracked reserves + accrued protocol fees.
    function skim(address to) external onlyOwner nonReentrant returns (uint256 excessA, uint256 excessB) {
        require(to != address(0), "ZERO_ADDRESS");
        uint256 balA = SafeTransferLib.balanceOf(tokenA, address(this));
        uint256 balB = SafeTransferLib.balanceOf(tokenB, address(this));
        uint256 accountedA = reserveA + protocolFeesA;
        uint256 accountedB = reserveB + protocolFeesB;

        if (balA > accountedA) {
            excessA = balA - accountedA;
            SafeTransferLib.safeTransfer(tokenA, to, excessA);
        }
        if (balB > accountedB) {
            excessB = balB - accountedB;
            SafeTransferLib.safeTransfer(tokenB, to, excessB);
        }
        emit Skimmed(to, excessA, excessB);
    }

    function getReserves() external view returns (uint256, uint256) {
        return (reserveA, reserveB);
    }

    function computeOptimalAmounts(uint256 amountADesired, uint256 amountBDesired)
        public
        view
        returns (uint256 amountA, uint256 amountB)
    {
        if (reserveA == 0 && reserveB == 0) {
            return (amountADesired, amountBDesired);
        }
        uint256 amountBOptimal = FullMath.mulDiv(amountADesired, reserveB, reserveA);
        if (amountBOptimal <= amountBDesired) {
            return (amountADesired, amountBOptimal);
        }
        uint256 amountAOptimal = FullMath.mulDiv(amountBDesired, reserveA, reserveB);
        return (amountAOptimal, amountBDesired);
    }

    function addLiquidity(
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address recipient,
        uint256 deadline
    )
        external
        nonReentrant
        ensureDeadline(deadline)
        checkCompliance(msg.sender)
        checkCompliance(recipient)
        returns (uint256 amountA, uint256 amountB, uint256 mintedShares)
    {
        return _addLiquidity(
            msg.sender,
            msg.sender,
            recipient,
            amountADesired,
            amountBDesired,
            amountAMin,
            amountBMin
        );
    }

    /// @notice Router-forwarded liquidity deposit enforcing ERC-3643 compliance on BOTH provider and recipient.
    function addLiquidityFor(
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address provider,
        address recipient,
        uint256 deadline
    )
        external
        nonReentrant
        ensureDeadline(deadline)
        checkCompliance(provider)
        checkCompliance(recipient)
        returns (uint256 amountA, uint256 amountB, uint256 mintedShares)
    {
        require(msg.sender == router, "ONLY_ROUTER");
        return _addLiquidity(
            msg.sender,
            provider,
            recipient,
            amountADesired,
            amountBDesired,
            amountAMin,
            amountBMin
        );
    }

    function _addLiquidity(
        address payer,
        address provider,
        address recipient,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin
    ) internal returns (uint256 amountA, uint256 amountB, uint256 mintedShares) {
        require(recipient != address(0), "ZERO_RECIPIENT");
        require(amountADesired > 0 && amountBDesired > 0, "ZERO_AMOUNT");

        (amountA, amountB) = computeOptimalAmounts(amountADesired, amountBDesired);
        require(amountA >= amountAMin && amountB >= amountBMin, "SLIPPAGE_EXCEEDED");
        require(amountA > 0 && amountB > 0, "ZERO_OPTIMAL_AMOUNT");

        uint256 balABefore = SafeTransferLib.balanceOf(tokenA, address(this));
        uint256 balBBefore = SafeTransferLib.balanceOf(tokenB, address(this));
        SafeTransferLib.safeTransferFrom(tokenA, payer, address(this), amountA);
        SafeTransferLib.safeTransferFrom(tokenB, payer, address(this), amountB);
        uint256 receivedA = SafeTransferLib.balanceOf(tokenA, address(this)) - balABefore;
        uint256 receivedB = SafeTransferLib.balanceOf(tokenB, address(this)) - balBBefore;
        require(receivedA >= amountAMin && receivedB >= amountBMin, "RECEIVED_SLIPPAGE");

        if (totalShares == 0) {
            uint256 liquidity = FullMath.sqrt(receivedA * receivedB);
            require(liquidity > MINIMUM_LIQUIDITY, "INSUFFICIENT_INITIAL_LIQUIDITY");
            shares[DEAD_ADDRESS] = MINIMUM_LIQUIDITY;
            totalShares = MINIMUM_LIQUIDITY;
            mintedShares = liquidity - MINIMUM_LIQUIDITY;
        } else {
            uint256 shareA = FullMath.mulDiv(receivedA, totalShares, reserveA);
            uint256 shareB = FullMath.mulDiv(receivedB, totalShares, reserveB);
            mintedShares = shareA < shareB ? shareA : shareB;
        }
        require(mintedShares > 0, "ZERO_SHARES");

        shares[recipient] += mintedShares;
        totalShares += mintedShares;
        reserveA += receivedA;
        reserveB += receivedB;

        emit LiquidityAdded(provider, recipient, receivedA, receivedB, mintedShares);
        return (receivedA, receivedB, mintedShares);
    }

    function removeLiquidity(
        uint256 shareAmount,
        uint256 minAmountA,
        uint256 minAmountB,
        address recipient,
        uint256 deadline
    )
        external
        nonReentrant
        ensureDeadline(deadline)
        checkCompliance(recipient)
        returns (uint256 amountA, uint256 amountB)
    {
        require(recipient != address(0), "ZERO_RECIPIENT");
        require(shareAmount > 0 && shares[msg.sender] >= shareAmount, "INVALID_SHARES");

        amountA = FullMath.mulDiv(shareAmount, reserveA, totalShares);
        amountB = FullMath.mulDiv(shareAmount, reserveB, totalShares);
        require(amountA >= minAmountA && amountB >= minAmountB, "SLIPPAGE_EXCEEDED");

        shares[msg.sender] -= shareAmount;
        totalShares -= shareAmount;
        reserveA -= amountA;
        reserveB -= amountB;

        SafeTransferLib.safeTransfer(tokenA, recipient, amountA);
        SafeTransferLib.safeTransfer(tokenB, recipient, amountB);

        emit LiquidityRemoved(msg.sender, recipient, amountA, amountB, shareAmount);
    }

    function quoteOut(address tokenIn, uint256 amountIn)
        public
        view
        returns (uint256 amountOut, uint256 feeAmount)
    {
        bool isAIn = tokenIn == tokenA;
        require(isAIn || tokenIn == tokenB, "INVALID_TOKEN");
        require(amountIn > 0, "ZERO_INPUT");

        uint256 resIn = isAIn ? reserveA : reserveB;
        uint256 resOut = isAIn ? reserveB : reserveA;
        require(resIn > 0 && resOut > 0, "EMPTY_RESERVES");

        feeAmount = (amountIn * feeBps + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        if (feeAmount >= amountIn) {
            return (0, feeAmount);
        }
        uint256 amountInAfterFee = amountIn - feeAmount;
        amountOut = _computeOutput(isAIn, resIn, resOut, amountInAfterFee);
    }

    function getAmountOut(address tokenIn, uint256 amountIn)
        external
        view
        returns (uint256 amountOut, uint256 feeAmount)
    {
        return quoteOut(tokenIn, amountIn);
    }

    function swap(
        address tokenIn,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    )
        external
        nonReentrant
        ensureDeadline(deadline)
        checkCompliance(msg.sender)
        checkCompliance(recipient)
        returns (uint256 amountOut)
    {
        return _executeSwap(msg.sender, msg.sender, recipient, tokenIn, amountIn, minAmountOut);
    }

    function swapFor(
        address tokenIn,
        uint256 amountIn,
        uint256 minAmountOut,
        address trader,
        address recipient,
        uint256 deadline
    )
        external
        nonReentrant
        ensureDeadline(deadline)
        checkCompliance(trader)
        returns (uint256 amountOut)
    {
        require(msg.sender == router, "ONLY_ROUTER");
        if (complianceRequired && recipient != router) {
            require(address(registry) != address(0) && registry.isVerified(recipient), "SSDID_REQUIRED");
        }
        return _executeSwap(msg.sender, trader, recipient, tokenIn, amountIn, minAmountOut);
    }

    function _executeSwap(
        address payer,
        address trader,
        address recipient,
        address tokenIn,
        uint256 amountIn,
        uint256 minAmountOut
    ) internal returns (uint256 amountOut) {
        require(recipient != address(0), "ZERO_RECIPIENT");
        bool isAIn = tokenIn == tokenA;
        require(isAIn || tokenIn == tokenB, "INVALID_TOKEN");
        require(amountIn > 0, "ZERO_INPUT");

        address tokenOut = isAIn ? tokenB : tokenA;
        uint256 oldResA = reserveA;
        uint256 oldResB = reserveB;
        uint256 resIn = isAIn ? oldResA : oldResB;
        uint256 resOut = isAIn ? oldResB : oldResA;
        require(resIn > 0 && resOut > 0, "EMPTY_RESERVES");

        uint256 balInBefore = SafeTransferLib.balanceOf(tokenIn, address(this));
        SafeTransferLib.safeTransferFrom(tokenIn, payer, address(this), amountIn);
        uint256 receivedIn = SafeTransferLib.balanceOf(tokenIn, address(this)) - balInBefore;
        require(receivedIn > 0, "ZERO_RECEIVED");

        uint256 feeAmount = (receivedIn * feeBps + BPS_DENOMINATOR - 1) / BPS_DENOMINATOR;
        require(receivedIn > feeAmount, "DUST_INPUT");

        // Split fee cleanly: protocol cut isolated from LP reserves (if feeRecipient is set)
        uint256 protocolCut = (feeRecipient != address(0) && protocolFeeShareBps > 0)
            ? (feeAmount * protocolFeeShareBps) / BPS_DENOMINATOR
            : 0;
        uint256 reserveInAdd = receivedIn - protocolCut;
        uint256 amountInAfterFee = receivedIn - feeAmount;

        amountOut = _computeOutput(isAIn, resIn, resOut, amountInAfterFee);
        require(amountOut > 0 && amountOut < resOut, "INSUFFICIENT_OUTPUT");
        require(amountOut >= minAmountOut, "SLIPPAGE_EXCEEDED");

        uint256 newResA;
        uint256 newResB;
        if (isAIn) {
            newResA = oldResA + reserveInAdd;
            newResB = oldResB - amountOut;
            protocolFeesA += protocolCut;
        } else {
            newResA = oldResA - amountOut;
            newResB = oldResB + reserveInAdd;
            protocolFeesB += protocolCut;
        }

        // Strict post-swap invariant enforcement (overflow-safe)
        if (isStableFX) {
            uint256 dOld = _computeD(_toNorm(oldResA, true), _toNorm(oldResB, false));
            uint256 dNew = _computeD(_toNorm(newResA, true), _toNorm(newResB, false));
            require(dNew >= dOld, "STABLE_INVARIANT_VIOLATION");
        } else {
            // Check newResA * newResB >= oldResA * oldResB using safe ratio comparison
            require(
                FullMath.mulDiv(newResA, newResB, oldResA) >= oldResB,
                "INVARIANT_VIOLATION"
            );
        }

        reserveA = newResA;
        reserveB = newResB;

        SafeTransferLib.safeTransfer(tokenOut, recipient, amountOut);

        emit Swapped(trader, recipient, tokenIn, receivedIn, amountOut, feeAmount, protocolCut);
    }

    function _computeOutput(
        bool isAIn,
        uint256 resIn,
        uint256 resOut,
        uint256 amountInAfterFee
    ) internal view returns (uint256) {
        if (!isStableFX) {
            return FullMath.mulDiv(resOut, amountInAfterFee, resIn + amountInAfterFee);
        }
        uint256 x = _toNorm(resIn, isAIn);
        uint256 y = _toNorm(resOut, !isAIn);
        uint256 dx = _toNorm(amountInAfterFee, isAIn);
        uint256 d = _computeD(x, y);
        uint256 yNew = _computeY(x + dx, d);
        if (yNew >= y) return 0;
        uint256 dy = y - yNew;
        return _fromNorm(dy, !isAIn);
    }

    function _toNorm(uint256 rawAmount, bool isA) internal view returns (uint256) {
        return FullMath.mulDiv(rawAmount, isA ? scaleA : scaleB, SCALE_UNIT);
    }

    function _fromNorm(uint256 normAmount, bool isA) internal view returns (uint256) {
        return FullMath.mulDiv(normAmount, SCALE_UNIT, isA ? scaleA : scaleB);
    }

    /// @notice Curve 2-asset StableSwap invariant D solver (Newton-Raphson).
    function _computeD(uint256 x, uint256 y) internal view returns (uint256) {
        uint256 s = x + y;
        if (s == 0) return 0;
        uint256 d = s;
        uint256 ann = ampA * 4; // A * n^n where n = 2 -> n^n = 4

        for (uint256 i = 0; i < 64; i++) {
            // dP = D^3 / (4 * x * y)
            uint256 dP = FullMath.mulDiv(d, d, 2 * x);
            dP = FullMath.mulDiv(dP, d, 2 * y);
            uint256 dPrev = d;
            d = FullMath.mulDiv(ann * s + 2 * dP, d, (ann - 1) * d + 3 * dP);
            if (d > dPrev ? d - dPrev <= 1 : dPrev - d <= 1) {
                return d;
            }
        }
        return d;
    }

    /// @notice Curve 2-asset StableSwap y solver given new x and invariant D (rounds UP for pool safety).
    function _computeY(uint256 xNew, uint256 d) internal view returns (uint256) {
        require(xNew > 0 && d > 0, "ZERO_STABLE_PARAM");
        uint256 ann = ampA * 4;
        // c = D^3 / (4 * xNew * ann)
        uint256 c = FullMath.mulDiv(d, d, 2 * xNew);
        c = FullMath.mulDiv(c, d, 2 * ann);
        uint256 b = xNew + (d / ann);

        uint256 y = d;
        for (uint256 i = 0; i < 64; i++) {
            uint256 yPrev = y;
            uint256 num = y * y + c;
            uint256 den = 2 * y + b - d;
            y = (num + den - 1) / den; // Round UP to strictly preserve D_new >= D_old
            if (y > yPrev ? y - yPrev <= 1 : yPrev - y <= 1) {
                // One extra safety bump if rounded down at boundary
                return y + 1;
            }
        }
        return y + 1;
    }
}
