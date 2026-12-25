// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable2Step} from "./SecurityBase.sol";

/// @title ProcureXPioneer (V2)
/// @notice Hardened Season 1 daily streak check-in, volume-gated swap/LP/vault points,
///         and anti-Sybil referrals (optional real-activity gate blocks free check-in farming).
contract ProcureXPioneer is Ownable2Step {
    struct Profile {
        uint64 streakDays;
        uint64 lastCheckInDay;
        uint64 referralsCount;
        uint256 points;
        address referrer;
        bool referralActivated;
    }

    address public authorizedRouter;
    mapping(address => bool) public authorizedRecorders;
    mapping(address => Profile) public profiles;
    mapping(address => mapping(uint64 => uint256)) public dailySwapPoints;

    // Volume-gating config per token (swaps, LP adds, vault deposits)
    mapping(address => uint256) public minAmountForPoints;
    mapping(address => uint256) public unitsPerPoint;
    bool public requireRealActivityForReferral;

    uint256 public constant CHECKIN_POINTS = 150;
    uint256 public constant REFERRAL_BONUS = 200;
    uint256 public constant MAX_DAILY_SWAP_POINTS = 500;

    event CheckedIn(address indexed user, uint64 streakDays, uint256 pointsAwarded);
    event SwapPointsAwarded(address indexed user, uint256 pointsAwarded);
    event ReferralBound(address indexed user, address indexed referrer);
    event ReferralActivated(address indexed user, address indexed referrer, uint256 bonus);
    event AuthorizedRouterUpdated(address indexed router);
    event AuthorizedRecorderUpdated(address indexed recorder, bool allowed);
    event PointTokenConfigured(address indexed token, uint256 minAmount, uint256 unitsPerPoint);
    event RealActivityReferralGateUpdated(bool required);

    modifier onlyAuthorized() {
        require(msg.sender == authorizedRouter || authorizedRecorders[msg.sender], "ONLY_ROUTER");
        _;
    }

    function setAuthorizedRouter(address _router) external onlyOwner {
        require(_router != address(0), "ZERO_ADDRESS");
        authorizedRouter = _router;
        emit AuthorizedRouterUpdated(_router);
    }

    function setAuthorizedRecorder(address recorder, bool allowed) external onlyOwner {
        require(recorder != address(0), "ZERO_ADDRESS");
        authorizedRecorders[recorder] = allowed;
        emit AuthorizedRecorderUpdated(recorder, allowed);
    }

    function configurePointToken(address token, uint256 minAmount, uint256 unitAmount) external onlyOwner {
        require(token != address(0), "ZERO_TOKEN");
        minAmountForPoints[token] = minAmount;
        unitsPerPoint[token] = unitAmount;
        emit PointTokenConfigured(token, minAmount, unitAmount);
    }

    function setRequireRealActivityForReferral(bool _req) external onlyOwner {
        requireRealActivityForReferral = _req;
        emit RealActivityReferralGateUpdated(_req);
    }

    function bindReferral(address referrer) external {
        require(referrer != address(0) && referrer != msg.sender, "INVALID_REFERRER");
        Profile storage user = profiles[msg.sender];
        require(user.referrer == address(0), "ALREADY_BOUND");
        require(profiles[referrer].referrer != msg.sender, "MUTUAL_REFERRAL");

        user.referrer = referrer;
        emit ReferralBound(msg.sender, referrer);
    }

    function checkIn() external {
        Profile storage user = profiles[msg.sender];
        uint64 today = uint64(block.timestamp / 1 days);
        require(today > user.lastCheckInDay, "ALREADY_CHECKED_IN");

        if (user.lastCheckInDay != 0 && today == user.lastCheckInDay + 1) {
            user.streakDays += 1;
        } else {
            user.streakDays = 1;
        }

        user.lastCheckInDay = today;
        user.points += CHECKIN_POINTS;
        if (!requireRealActivityForReferral) {
            _activateReferralIfNeeded(msg.sender, user);
        }

        emit CheckedIn(msg.sender, user.streakDays, CHECKIN_POINTS);
    }

    function recordSwap(address trader, uint256 points) external onlyAuthorized {
        _awardDailyActivity(trader, points);
    }

    /// @notice Volume-gated points recorder for swaps, LP adds, and vault deposits.
    ///         Silently returns 0 points (never reverts) when below dust threshold or unconfigured.
    function recordActivity(address user, uint256 amount, address token) external onlyAuthorized {
        if (user == address(0) || amount == 0) return;
        uint256 minAmt = minAmountForPoints[token];
        if (minAmt > 0 && amount < minAmt) return;
        uint256 unitAmt = unitsPerPoint[token];
        if (unitAmt == 0) return;
        uint256 pts = amount / unitAmt;
        if (pts == 0) return;
        _awardDailyActivity(user, pts);
    }

    function _awardDailyActivity(address trader, uint256 points) internal {
        if (trader == address(0) || points == 0) return;
        uint64 today = uint64(block.timestamp / 1 days);
        uint256 usedToday = dailySwapPoints[trader][today];
        if (usedToday >= MAX_DAILY_SWAP_POINTS) {
            Profile storage cappedUser = profiles[trader];
            _activateReferralIfNeeded(trader, cappedUser);
            return;
        }
        uint256 allowed = MAX_DAILY_SWAP_POINTS - usedToday;
        uint256 awarded = points > allowed ? allowed : points;
        dailySwapPoints[trader][today] = usedToday + awarded;

        Profile storage user = profiles[trader];
        user.points += awarded;
        _activateReferralIfNeeded(trader, user);
        emit SwapPointsAwarded(trader, awarded);
    }

    function _activateReferralIfNeeded(address userAddr, Profile storage user) internal {
        if (user.referrer != address(0) && !user.referralActivated) {
            user.referralActivated = true;
            Profile storage ref = profiles[user.referrer];
            ref.referralsCount += 1;
            ref.points += REFERRAL_BONUS;
            emit ReferralActivated(userAddr, user.referrer, REFERRAL_BONUS);
        }
    }
}
