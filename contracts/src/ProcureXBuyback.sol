// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

interface IBuybackRouter {
    function swapExactIn(
        address[] calldata path,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    ) external returns (uint256 amountOut);
}

/// @title ProcureXBuyback
/// @notice Pons-style MEV-protected TWAP buyback & burn engine.
///         Uses MYRC balance held by this contract to buy back the target token via ProcureXRouter
///         and burn 100% permanently to 0xdead (rate-limited by cooldown + per-call MEV cap).
contract ProcureXBuyback is Ownable2Step, ReentrancyGuard {
    address public immutable router;
    address public immutable myrc;
    address public buybackToken;
    address public keeper;
    address public constant DEAD_ADDRESS = address(0xdead);

    uint256 public minInterval = 1 hours;
    uint256 public minMyrcPerBuyback = 10 ether;
    uint256 public maxMyrcPerBuyback = 10_000 ether;
    uint256 public lastBuybackAt;
    uint256 public totalMyrcSpent;
    uint256 public totalTokensBurned;

    event BuybackExecuted(uint256 myrcSpent, uint256 tokensBurned, address indexed caller);
    event ConfigUpdated(address indexed buybackToken, uint256 minInterval, uint256 maxMyrcPerBuyback);
    event KeeperUpdated(address indexed previousKeeper, address indexed newKeeper);
    event MinMyrcUpdated(uint256 newMinMyrc);

    modifier onlyKeeper() {
        require(msg.sender == keeper || msg.sender == owner, "ONLY_KEEPER");
        _;
    }

    constructor(address _router, address _myrc, address _buybackToken) {
        require(_router != address(0) && _myrc != address(0) && _buybackToken != address(0), "ZERO_ADDRESS");
        router = _router;
        myrc = _myrc;
        buybackToken = _buybackToken;
        keeper = msg.sender;
        emit KeeperUpdated(address(0), msg.sender);
    }

    function setKeeper(address _keeper) external onlyOwner {
        require(_keeper != address(0), "ZERO_ADDRESS");
        emit KeeperUpdated(keeper, _keeper);
        keeper = _keeper;
    }

    function setMinMyrcPerBuyback(uint256 _min) external onlyOwner {
        require(_min <= maxMyrcPerBuyback, "INVALID_MIN");
        minMyrcPerBuyback = _min;
        emit MinMyrcUpdated(_min);
    }

    function setConfig(address _buybackToken, uint256 _minInterval, uint256 _maxMyrcPerBuyback)
        external
        onlyOwner
    {
        require(_buybackToken != address(0) && _buybackToken != myrc, "INVALID_TOKEN");
        require(_minInterval >= 10 minutes, "INTERVAL_TOO_SHORT");
        require(_maxMyrcPerBuyback > 0 && _maxMyrcPerBuyback >= minMyrcPerBuyback, "INVALID_MAX");
        buybackToken = _buybackToken;
        minInterval = _minInterval;
        maxMyrcPerBuyback = _maxMyrcPerBuyback;
        emit ConfigUpdated(_buybackToken, _minInterval, _maxMyrcPerBuyback);
    }

    function executeBuyback(uint256 myrcAmount, uint256 minTokensOut, uint256 deadline)
        external
        onlyKeeper
        nonReentrant
        returns (uint256 burned)
    {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        require(block.timestamp >= lastBuybackAt + minInterval, "COOLDOWN_ACTIVE");
        require(minTokensOut > 0, "ZERO_MIN_OUT");
        require(myrcAmount >= minMyrcPerBuyback && myrcAmount <= maxMyrcPerBuyback, "AMOUNT_OUT_OF_BOUNDS");
        require(SafeTransferLib.balanceOf(myrc, address(this)) >= myrcAmount, "INSUFFICIENT_MYRC");

        lastBuybackAt = block.timestamp;
        SafeTransferLib.safeApprove(myrc, router, 0);
        SafeTransferLib.safeApprove(myrc, router, myrcAmount);

        address[] memory path = new address[](2);
        path[0] = myrc;
        path[1] = buybackToken;

        burned = IBuybackRouter(router).swapExactIn(path, myrcAmount, minTokensOut, DEAD_ADDRESS, deadline);
        SafeTransferLib.safeApprove(myrc, router, 0);

        totalMyrcSpent += myrcAmount;
        totalTokensBurned += burned;

        emit BuybackExecuted(myrcAmount, burned, msg.sender);
    }
}
