// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ProcureXPool} from "./ProcureXPool.sol";
import {Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

interface IPioneerRecorder {
    function recordSwap(address trader, uint256 points) external;
    function recordActivity(address user, uint256 amount, address token) external;
    function unitsPerPoint(address token) external view returns (uint256);
}

/// @title ProcureXRouter (V2.1)
/// @notice Frontier multi-hop swap & liquidity router for ProcureX on TEIZA NEXA.
///         Uses addLiquidityFor & swapFor so ERC-3643 compliance is strictly verified on the
///         end user (never the Router contract) across both open and gated pools.
///         Supports volume-gated Pioneer activity recording for swaps and LP adds.
contract ProcureXRouter is Ownable2Step, ReentrancyGuard {
    IPioneerRecorder public pioneer;

    mapping(address => mapping(address => address)) public getPool;
    uint256 public constant SWAP_POINTS_PER_HOP = 25;

    event PoolRegistered(address indexed tokenA, address indexed tokenB, address indexed pool);
    event MultiHopSwapped(
        address indexed trader,
        address indexed recipient,
        address indexed tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 hops
    );
    event PioneerUpdated(address indexed pioneer);

    function setPioneer(address _pioneer) external onlyOwner {
        pioneer = IPioneerRecorder(_pioneer);
        emit PioneerUpdated(_pioneer);
    }

    function registerPool(address poolAddr) external onlyOwner {
        require(poolAddr != address(0), "ZERO_ADDRESS");
        ProcureXPool pool = ProcureXPool(poolAddr);
        address a = pool.tokenA();
        address b = pool.tokenB();
        require(a != b && a != address(0) && b != address(0), "INVALID_POOL");
        getPool[a][b] = poolAddr;
        getPool[b][a] = poolAddr;
        emit PoolRegistered(a, b, poolAddr);
    }

    function quoteExactIn(address[] calldata path, uint256 amountIn)
        external
        view
        returns (uint256 amountOut, uint256 totalFeeBps)
    {
        uint256 len = path.length;
        require(len >= 2 && len <= 4, "INVALID_PATH");
        require(amountIn > 0, "ZERO_INPUT");

        uint256 currentAmount = amountIn;
        for (uint256 i = 0; i < len - 1; i++) {
            address poolAddr = getPool[path[i]][path[i + 1]];
            require(poolAddr != address(0), "POOL_NOT_FOUND");
            ProcureXPool pool = ProcureXPool(poolAddr);
            (currentAmount, ) = pool.quoteOut(path[i], currentAmount);
            totalFeeBps += pool.feeBps();
        }
        return (currentAmount, totalFeeBps);
    }

    function swapExactIn(
        address[] calldata path,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    ) external nonReentrant returns (uint256 amountOut) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        uint256 len = path.length;
        require(len >= 2 && len <= 4, "INVALID_PATH");
        require(recipient != address(0), "ZERO_RECIPIENT");
        require(amountIn > 0, "ZERO_INPUT");

        address tokenIn = path[0];
        uint256 balBefore = SafeTransferLib.balanceOf(tokenIn, address(this));
        SafeTransferLib.safeTransferFrom(tokenIn, msg.sender, address(this), amountIn);
        uint256 currentAmount = SafeTransferLib.balanceOf(tokenIn, address(this)) - balBefore;
        require(currentAmount > 0, "ZERO_RECEIVED");
        uint256 receivedIn = currentAmount;

        uint256 hops = len - 1;
        for (uint256 i = 0; i < hops; i++) {
            address hopIn = path[i];
            address hopOut = path[i + 1];
            address poolAddr = getPool[hopIn][hopOut];
            require(poolAddr != address(0), "POOL_NOT_FOUND");

            SafeTransferLib.safeApprove(hopIn, poolAddr, 0);
            SafeTransferLib.safeApprove(hopIn, poolAddr, currentAmount);

            address hopRecipient = (i == hops - 1) ? recipient : address(this);
            uint256 hopMinOut = (i == hops - 1) ? minAmountOut : 1;

            uint256 outBalBefore = hopRecipient == address(this)
                ? SafeTransferLib.balanceOf(hopOut, address(this))
                : 0;

            uint256 reportedOut = ProcureXPool(poolAddr).swapFor(
                hopIn,
                currentAmount,
                hopMinOut,
                msg.sender,
                hopRecipient,
                deadline
            );

            SafeTransferLib.safeApprove(hopIn, poolAddr, 0);

            if (hopRecipient == address(this)) {
                currentAmount = SafeTransferLib.balanceOf(hopOut, address(this)) - outBalBefore;
            } else {
                currentAmount = reportedOut;
            }
        }

        require(currentAmount >= minAmountOut, "SLIPPAGE_EXCEEDED");

        if (address(pioneer) != address(0)) {
            uint256 unitAmt = 0;
            try pioneer.unitsPerPoint(tokenIn) returns (uint256 u) {
                unitAmt = u;
            } catch {}
            if (unitAmt > 0) {
                try pioneer.recordActivity(msg.sender, receivedIn, tokenIn) {} catch {}
            } else {
                pioneer.recordSwap(msg.sender, hops * SWAP_POINTS_PER_HOP);
            }
        }

        emit MultiHopSwapped(msg.sender, recipient, path[0], path[len - 1], amountIn, currentAmount, hops);
        return currentAmount;
    }

    /// @notice Optimal-ratio liquidity add forwarding msg.sender for ERC-3643/SSDID compliance verification.
    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address recipient,
        uint256 deadline
    )
        external
        nonReentrant
        returns (uint256 amountA, uint256 amountB, uint256 mintedShares)
    {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        address poolAddr = getPool[tokenA][tokenB];
        require(poolAddr != address(0), "POOL_NOT_FOUND");
        ProcureXPool pool = ProcureXPool(poolAddr);

        bool ordered = pool.tokenA() == tokenA;
        (uint256 dA, uint256 dB) = ordered ? (amountADesired, amountBDesired) : (amountBDesired, amountADesired);
        (uint256 mA, uint256 mB) = ordered ? (amountAMin, amountBMin) : (amountBMin, amountAMin);
        address tA = pool.tokenA();
        address tB = pool.tokenB();

        (uint256 optA, uint256 optB) = pool.computeOptimalAmounts(dA, dB);
        require(optA >= mA && optB >= mB, "SLIPPAGE_EXCEEDED");

        uint256 balABefore = SafeTransferLib.balanceOf(tA, address(this));
        uint256 balBBefore = SafeTransferLib.balanceOf(tB, address(this));
        SafeTransferLib.safeTransferFrom(tA, msg.sender, address(this), optA);
        SafeTransferLib.safeTransferFrom(tB, msg.sender, address(this), optB);
        uint256 recA = SafeTransferLib.balanceOf(tA, address(this)) - balABefore;
        uint256 recB = SafeTransferLib.balanceOf(tB, address(this)) - balBBefore;
        require(recA > 0 && recB > 0, "ZERO_RECEIVED");

        SafeTransferLib.safeApprove(tA, poolAddr, 0);
        SafeTransferLib.safeApprove(tB, poolAddr, 0);
        SafeTransferLib.safeApprove(tA, poolAddr, recA);
        SafeTransferLib.safeApprove(tB, poolAddr, recB);

        (uint256 usedA, uint256 usedB, uint256 sharesOut) = pool.addLiquidityFor(
            recA,
            recB,
            mA,
            mB,
            msg.sender,
            recipient,
            deadline
        );

        SafeTransferLib.safeApprove(tA, poolAddr, 0);
        SafeTransferLib.safeApprove(tB, poolAddr, 0);

        if (recA > usedA) {
            SafeTransferLib.safeTransfer(tA, msg.sender, recA - usedA);
        }
        if (recB > usedB) {
            SafeTransferLib.safeTransfer(tB, msg.sender, recB - usedB);
        }

        if (address(pioneer) != address(0) && usedA > 0) {
            try pioneer.recordActivity(recipient, usedA, tA) {} catch {}
        }

        return ordered ? (usedA, usedB, sharesOut) : (usedB, usedA, sharesOut);
    }
}
