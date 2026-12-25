// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

interface IPioneerActivity {
    function recordActivity(address user, uint256 amount, address token) external;
}

/// @title ProcureXVault (V2)
/// @notice Hardened Shariah-aligned 1:1 principal-protected No-Loss Prize Vault with:
///         - Time-Weighted Average Balance (TWAB) cumulative ticket-seconds accumulator
///         - Anti-snipe minimum hold window (default 24h) enforced via isDrawEligible()
///         - Unstoppable 1:1 withdrawals (never blocked by paused deposits)
///         - Optional non-blocking Pioneer activity recorder hook
contract ProcureXVault is Ownable2Step, ReentrancyGuard {
    string public name;
    string public symbol;
    address public immutable asset;
    uint16 public immutable prizeMultiplierBps;

    bool public paused;
    address public pioneer;
    uint64 public minHoldSeconds = 24 hours;

    uint256 public totalAssets;
    uint256 public totalShares;
    uint256 public totalPrizeTickets;

    mapping(address => uint256) public balanceOf;
    mapping(address => uint256) public prizeTicketsOf;

    // TWAB & hold-window anti-snipe state
    mapping(address => uint256) public cumulativeTicketSeconds;
    mapping(address => uint64) public lastTicketUpdateAt;
    mapping(address => uint64) public depositedAt;
    uint256 public totalCumulativeTicketSeconds;
    uint64 public totalLastUpdateAt;

    event Deposited(address indexed user, uint256 amount, uint256 sharesMinted, uint256 ticketsAdded);
    event Withdrawn(address indexed user, uint256 sharesBurned, uint256 amountReturned, uint256 ticketsRemoved);
    event PausedUpdated(bool paused);
    event MinHoldSecondsUpdated(uint64 previousSeconds, uint64 newSeconds);
    event PioneerUpdated(address indexed pioneer);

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
        totalLastUpdateAt = uint64(block.timestamp);
    }

    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
        emit PausedUpdated(_paused);
    }

    function setMinHoldSeconds(uint64 _seconds) external onlyOwner {
        require(_seconds <= 7 days, "HOLD_TOO_LONG");
        emit MinHoldSecondsUpdated(minHoldSeconds, _seconds);
        minHoldSeconds = _seconds;
    }

    function setPioneer(address _pioneer) external onlyOwner {
        pioneer = _pioneer;
        emit PioneerUpdated(_pioneer);
    }

    function _syncTwab(address user) internal {
        uint64 nowTs = uint64(block.timestamp);
        if (totalLastUpdateAt == 0) {
            totalLastUpdateAt = nowTs;
        } else if (nowTs > totalLastUpdateAt) {
            totalCumulativeTicketSeconds += totalPrizeTickets * (nowTs - totalLastUpdateAt);
            totalLastUpdateAt = nowTs;
        }

        uint64 userLast = lastTicketUpdateAt[user];
        if (userLast == 0) {
            lastTicketUpdateAt[user] = nowTs;
        } else if (nowTs > userLast) {
            cumulativeTicketSeconds[user] += prizeTicketsOf[user] * (nowTs - userLast);
            lastTicketUpdateAt[user] = nowTs;
        }
    }

    function currentTicketSeconds(address user) external view returns (uint256) {
        uint256 acc = cumulativeTicketSeconds[user];
        uint64 last = lastTicketUpdateAt[user];
        if (last != 0 && block.timestamp > last) {
            acc += prizeTicketsOf[user] * (block.timestamp - last);
        }
        return acc;
    }

    function currentTotalTicketSeconds() external view returns (uint256) {
        uint256 acc = totalCumulativeTicketSeconds;
        if (totalLastUpdateAt != 0 && block.timestamp > totalLastUpdateAt) {
            acc += totalPrizeTickets * (block.timestamp - totalLastUpdateAt);
        }
        return acc;
    }

    function isDrawEligible(address user) public view returns (bool) {
        uint64 depAt = depositedAt[user];
        return balanceOf[user] > 0 && depAt > 0 && block.timestamp >= uint256(depAt) + minHoldSeconds;
    }

    function eligibleTicketsOf(address user) external view returns (uint256) {
        return isDrawEligible(user) ? prizeTicketsOf[user] : 0;
    }

    function deposit(uint256 amount, uint256 minShares, uint256 deadline)
        external
        nonReentrant
        ensureDeadline(deadline)
        returns (uint256 sharesMinted)
    {
        require(!paused, "DEPOSITS_PAUSED");
        require(amount > 0, "ZERO_AMOUNT");

        _syncTwab(msg.sender);

        uint256 balBefore = SafeTransferLib.balanceOf(asset, address(this));
        SafeTransferLib.safeTransferFrom(asset, msg.sender, address(this), amount);
        uint256 received = SafeTransferLib.balanceOf(asset, address(this)) - balBefore;
        require(received >= minShares && received > 0, "SLIPPAGE_EXCEEDED");

        if (balanceOf[msg.sender] == 0) {
            depositedAt[msg.sender] = uint64(block.timestamp);
        }

        sharesMinted = received;
        totalAssets += received;
        totalShares += sharesMinted;
        balanceOf[msg.sender] += sharesMinted;

        uint256 ticketsAdded = (received * prizeMultiplierBps) / 10_000;
        prizeTicketsOf[msg.sender] += ticketsAdded;
        totalPrizeTickets += ticketsAdded;

        if (pioneer != address(0)) {
            try IPioneerActivity(pioneer).recordActivity(msg.sender, received, asset) {} catch {}
        }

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

        _syncTwab(msg.sender);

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

        if (balanceOf[msg.sender] == 0) {
            depositedAt[msg.sender] = 0;
        }

        SafeTransferLib.safeTransfer(asset, msg.sender, amountReturned);
        emit Withdrawn(msg.sender, shares, amountReturned, ticketsRemoved);
    }
}
