// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IComplianceRegistry} from "./ComplianceRegistry.sol";
import {Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

interface IPioneerActivity {
    function recordActivity(address user, uint256 amount, address token) external;
}

/// @title SwiezVault (V2.10)
/// @notice Hardened Shariah-aligned 1:1 principal-protected No-Loss Prize Vault with:
///         - Per-epoch O(1) TWAB ticket-seconds accumulator (plus legacy cumulative view)
///         - Amount-weighted deposit timestamp anti-snipe (blocks 1-wei pre-deposit bypass)
///         - Optional ERC-3643/SSDID compliance gating on deposits only
///         - Unstoppable 1:1 withdrawals (never blocked by paused deposits or revoked SSDID)
contract SwiezVault is Ownable2Step, ReentrancyGuard {
    string public name;
    string public symbol;
    address public immutable asset;
    uint16 public immutable prizeMultiplierBps;

    bool public paused;
    address public pioneer;
    address public treasuryPrize;
    IComplianceRegistry public complianceRegistry;
    bool public complianceRequired;
    uint64 public minHoldSeconds = 24 hours;

    uint256 public totalAssets;
    uint256 public totalShares;
    uint256 public totalPrizeTickets;

    mapping(address => uint256) public balanceOf;
    mapping(address => uint256) public prizeTicketsOf;

    // Legacy lifetime & per-epoch TWAB + weighted hold-window anti-snipe state
    mapping(address => uint256) public cumulativeTicketSeconds;
    mapping(address => uint64) public lastTicketUpdateAt;
    mapping(address => uint64) public depositedAt;
    uint256 public totalCumulativeTicketSeconds;
    uint64 public totalLastUpdateAt;

    uint256 public currentEpoch = 1;
    uint64 public epochStartedAt;
    mapping(address => uint256) public epochTicketSeconds;
    mapping(address => uint256) public userEpoch;

    event Deposited(address indexed user, uint256 amount, uint256 sharesMinted, uint256 ticketsAdded);
    event Withdrawn(address indexed user, uint256 sharesBurned, uint256 amountReturned, uint256 ticketsRemoved);
    event PausedUpdated(bool paused);
    event MinHoldSecondsUpdated(uint64 previousSeconds, uint64 newSeconds);
    event PioneerUpdated(address indexed pioneer);
    event TreasuryPrizeUpdated(address indexed treasuryPrize);
    event ComplianceUpdated(address indexed registry, bool required);
    event EpochAdvanced(uint256 indexed newEpoch, uint64 startedAt);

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
        epochStartedAt = uint64(block.timestamp);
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

    function setTreasuryPrize(address _tp) external onlyOwner {
        treasuryPrize = _tp;
        emit TreasuryPrizeUpdated(_tp);
    }

    function setCompliance(address _registry, bool _required) external onlyOwner {
        if (_required) {
            require(_registry != address(0), "ZERO_REGISTRY");
        }
        complianceRegistry = IComplianceRegistry(_registry);
        complianceRequired = _required;
        emit ComplianceUpdated(_registry, _required);
    }

    function advanceEpoch() external {
        require(msg.sender == owner || msg.sender == treasuryPrize, "UNAUTHORIZED");
        currentEpoch += 1;
        epochStartedAt = uint64(block.timestamp);
        emit EpochAdvanced(currentEpoch, epochStartedAt);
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
        if (userEpoch[user] < currentEpoch) {
            epochTicketSeconds[user] = (nowTs > epochStartedAt)
                ? prizeTicketsOf[user] * (nowTs - epochStartedAt)
                : 0;
            userEpoch[user] = currentEpoch;
        } else if (userLast != 0 && nowTs > userLast) {
            epochTicketSeconds[user] += prizeTicketsOf[user] * (nowTs - userLast);
        }

        if (userLast == 0) {
            lastTicketUpdateAt[user] = nowTs;
        } else if (nowTs > userLast) {
            cumulativeTicketSeconds[user] += prizeTicketsOf[user] * (nowTs - userLast);
            lastTicketUpdateAt[user] = nowTs;
        }
    }

    function currentEpochTicketSeconds(address user) external view returns (uint256) {
        if (userEpoch[user] < currentEpoch) {
            return block.timestamp > epochStartedAt
                ? prizeTicketsOf[user] * (block.timestamp - epochStartedAt)
                : 0;
        }
        uint256 acc = epochTicketSeconds[user];
        uint64 last = lastTicketUpdateAt[user];
        if (last != 0 && block.timestamp > last) {
            acc += prizeTicketsOf[user] * (block.timestamp - last);
        }
        return acc;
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
        if (complianceRequired) {
            require(
                address(complianceRegistry) != address(0) && complianceRegistry.isVerified(msg.sender),
                "SSDID_REQUIRED"
            );
        }

        _syncTwab(msg.sender);

        uint256 balBefore = SafeTransferLib.balanceOf(asset, address(this));
        SafeTransferLib.safeTransferFrom(asset, msg.sender, address(this), amount);
        uint256 received = SafeTransferLib.balanceOf(asset, address(this)) - balBefore;
        require(received >= minShares && received > 0, "SLIPPAGE_EXCEEDED");

        uint256 prevBal = balanceOf[msg.sender];
        if (prevBal == 0) {
            depositedAt[msg.sender] = uint64(block.timestamp);
        } else {
            uint256 weightedTs = (prevBal * uint256(depositedAt[msg.sender]) + received * block.timestamp) /
                (prevBal + received);
            depositedAt[msg.sender] = uint64(weightedTs);
        }

        sharesMinted = received;
        totalAssets += received;
        totalShares += sharesMinted;
        balanceOf[msg.sender] = prevBal + sharesMinted;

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
