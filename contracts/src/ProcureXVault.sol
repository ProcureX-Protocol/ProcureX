// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

/// @title ProcureXVault
/// @notice Hardened Shariah-aligned principal-protected No-Loss Prize Vault with Ownable2Step.
///         Principal is 100% redeemable 1:1 anytime — even if deposits are paused.
contract ProcureXVault is Ownable2Step, ReentrancyGuard {
    string public name;
    string public symbol;
    address public immutable asset;
    uint16 public immutable prizeMultiplierBps;

    bool public paused;

    uint256 public totalAssets;
    uint256 public totalShares;
    uint256 public totalPrizeTickets;

    mapping(address => uint256) public balanceOf;
    mapping(address => uint256) public prizeTicketsOf;

    event Deposited(address indexed user, uint256 amount, uint256 sharesMinted, uint256 ticketsAdded);
    event Withdrawn(address indexed user, uint256 sharesBurned, uint256 amountReturned, uint256 ticketsRemoved);
    event PausedUpdated(bool paused);

    modifier ensureDeadline(uint256 deadline) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        _;
    }

    constructor(
        string memory _name,
        string memory _symbol,
        address _asset,
        uint16 _prizeMultiplierBps
    ) {
        require(_asset != address(0), "ZERO_ASSET");
        require(_prizeMultiplierBps > 0 && _prizeMultiplierBps <= 100_000, "INVALID_MULTIPLIER");
        name = _name;
        symbol = _symbol;
        asset = _asset;
        prizeMultiplierBps = _prizeMultiplierBps;
    }

    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
        emit PausedUpdated(_paused);
    }

    function deposit(uint256 amount, uint256 minShares, uint256 deadline)
        external
        nonReentrant
        ensureDeadline(deadline)
        returns (uint256 sharesMinted)
    {
        require(!paused, "DEPOSITS_PAUSED");
        require(amount > 0, "ZERO_AMOUNT");

        uint256 balBefore = SafeTransferLib.balanceOf(asset, address(this));
        SafeTransferLib.safeTransferFrom(asset, msg.sender, address(this), amount);
        uint256 received = SafeTransferLib.balanceOf(asset, address(this)) - balBefore;
        require(received >= minShares && received > 0, "SLIPPAGE_EXCEEDED");

        sharesMinted = received;
        totalAssets += received;
        totalShares += sharesMinted;
        balanceOf[msg.sender] += sharesMinted;

        uint256 ticketsAdded = (received * prizeMultiplierBps) / 10_000;
        prizeTicketsOf[msg.sender] += ticketsAdded;
        totalPrizeTickets += ticketsAdded;

        emit Deposited(msg.sender, received, sharesMinted, ticketsAdded);
    }

    function withdraw(uint256 shares, uint256 deadline)
        external
        nonReentrant
        ensureDeadline(deadline)
        returns (uint256 amountReturned)
    {
        uint256 prevShares = balanceOf[msg.sender];
        require(shares > 0 && prevShares >= shares, "INVALID_SHARES");

        uint256 prevTickets = prizeTicketsOf[msg.sender];
        uint256 ticketsRemoved = shares == prevShares
            ? prevTickets
            : (prevTickets * shares) / prevShares;

        balanceOf[msg.sender] = prevShares - shares;
        prizeTicketsOf[msg.sender] = prevTickets - ticketsRemoved;
        totalShares -= shares;
        totalAssets -= shares;
        totalPrizeTickets -= ticketsRemoved;
        amountReturned = shares;

        SafeTransferLib.safeTransfer(asset, msg.sender, amountReturned);
        emit Withdrawn(msg.sender, shares, amountReturned, ticketsRemoved);
    }
}
