// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable2Step, ReentrancyGuard, SafeTransferLib} from "./SecurityBase.sol";

interface IVaultEligibility {
    function isDrawEligible(address user) external view returns (bool);
}

/// @title ProcureXTreasuryAndPrize (V2.9)
/// @notice On-chain Shariah-compatible (Ujrah service-fee) revenue splitter for ProcureX.
///         - buybackAsset (MYRC) routes 50% Treasury / 30% Weekly Prize Pool / 20% Buyback & Burn.
///         - Non-buyback quote assets route 70% Treasury / 30% Weekly Prize Pool (0% stranded).
///         - Enforces on-chain vault TWAB eligibility and commit-reveal verifiable draw seeds.
contract ProcureXTreasuryAndPrize is Ownable2Step, ReentrancyGuard {
    address public treasury;
    address public buybackVault;
    address public buybackAsset;
    uint16 public treasurySplitBps; // e.g. 5000 = 50% treasury
    uint16 public buybackSplitBps; // e.g. 2000 = 20% buyback & burn; remainder = weekly prize pool
    uint16 public constant BPS_DENOMINATOR = 10_000;

    uint256 public epoch = 1;
    uint256 public nextDrawAt;
    mapping(address => uint256) public nextDrawAtByToken;
    mapping(address => uint256) public epochByToken;

    mapping(address => address) public prizeVaultByToken;
    mapping(address => bytes32) public drawCommitByToken;
    mapping(address => uint64) public drawCommitBlockByToken;

    mapping(address => uint256) public weeklyPrizeBalance;
    mapping(address => uint256) public totalTreasuryRevenue;
    mapping(address => uint256) public totalBuybackFunded;
    mapping(address => uint256) public totalPrizeFunded;
    mapping(address => uint256) public totalPrizePaid;

    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);
    event BuybackConfigUpdated(address indexed buybackVault, uint16 buybackSplitBps);
    event BuybackAssetUpdated(address indexed previousAsset, address indexed newAsset);
    event PrizeVaultUpdated(address indexed token, address indexed vault);
    event DrawSeedCommitted(address indexed token, bytes32 indexed commitHash, uint64 commitBlock);
    event BuybackFunded(address indexed token, uint256 amount);
    event SplitUpdated(uint16 treasurySplitBps, uint16 prizeSplitBps);
    event FeesDistributed(address indexed token, uint256 treasuryAmount, uint256 prizeAmount);
    event WeeklyPrizePaid(
        uint256 indexed epoch,
        address indexed token,
        address indexed winner,
        uint256 amount,
        bytes32 drawRef
    );

    constructor(address _treasury, uint16 _treasurySplitBps) {
        require(_treasury != address(0), "ZERO_TREASURY");
        require(_treasurySplitBps <= BPS_DENOMINATOR, "INVALID_SPLIT");
        treasury = _treasury;
        treasurySplitBps = _treasurySplitBps;
        nextDrawAt = block.timestamp + 7 days;
        emit TreasuryUpdated(address(0), _treasury);
        emit SplitUpdated(_treasurySplitBps, BPS_DENOMINATOR - _treasurySplitBps);
    }

    function setTreasury(address newTreasury) external onlyOwner {
        require(newTreasury != address(0), "ZERO_TREASURY");
        emit TreasuryUpdated(treasury, newTreasury);
        treasury = newTreasury;
    }

    function setBuybackConfig(address _buybackVault, uint16 _buybackSplitBps) external onlyOwner {
        if (_buybackSplitBps > 0) {
            require(_buybackVault != address(0), "ZERO_BUYBACK");
        }
        require(uint256(treasurySplitBps) + _buybackSplitBps <= BPS_DENOMINATOR, "INVALID_SPLIT");
        buybackVault = _buybackVault;
        buybackSplitBps = _buybackSplitBps;
        emit BuybackConfigUpdated(_buybackVault, _buybackSplitBps);
    }

    function setBuybackAsset(address _asset) external onlyOwner {
        emit BuybackAssetUpdated(buybackAsset, _asset);
        buybackAsset = _asset;
    }

    function setPrizeVault(address token, address vault) external onlyOwner {
        require(token != address(0), "ZERO_TOKEN");
        prizeVaultByToken[token] = vault;
        emit PrizeVaultUpdated(token, vault);
    }

    function setSplit(uint16 newTreasurySplitBps) external onlyOwner {
        require(uint256(newTreasurySplitBps) + buybackSplitBps <= BPS_DENOMINATOR, "INVALID_SPLIT");
        treasurySplitBps = newTreasurySplitBps;
        emit SplitUpdated(newTreasurySplitBps, BPS_DENOMINATOR - newTreasurySplitBps - buybackSplitBps);
    }

    /// @notice Commits a secret hash prior to revealing the verifiable draw seed on a later block.
    function commitDrawSeed(address token, bytes32 secretHash) external onlyOwner {
        require(token != address(0), "ZERO_TOKEN");
        require(secretHash != bytes32(0), "ZERO_COMMIT");
        drawCommitByToken[token] = secretHash;
        drawCommitBlockByToken[token] = uint64(block.number);
        emit DrawSeedCommitted(token, secretHash, uint64(block.number));
    }

    /// @notice Splits undistributed token balance between Treasury, Buyback Vault, and Weekly Prize Pool.
    function distribute(address token) external nonReentrant returns (uint256 treasuryAmt, uint256 prizeAmt) {
        require(token != address(0), "ZERO_TOKEN");
        uint256 bal = SafeTransferLib.balanceOf(token, address(this));
        uint256 reserved = weeklyPrizeBalance[token];
        require(bal > reserved, "NOTHING_TO_DISTRIBUTE");

        uint256 newFees = bal - reserved;
        bool routeBuyback = (
            buybackVault != address(0) &&
            buybackSplitBps > 0 &&
            (buybackAsset == address(0) || token == buybackAsset)
        );
        uint256 buybackAmt = 0;
        if (routeBuyback) {
            treasuryAmt = (newFees * treasurySplitBps) / BPS_DENOMINATOR;
            buybackAmt = (newFees * buybackSplitBps) / BPS_DENOMINATOR;
            prizeAmt = newFees - treasuryAmt - buybackAmt;
        } else {
            // Non-buyback quote assets route buyback share to Treasury so nothing strands in ProcureXBuyback.
            treasuryAmt = (newFees * (uint256(treasurySplitBps) + buybackSplitBps)) / BPS_DENOMINATOR;
            prizeAmt = newFees - treasuryAmt;
        }

        if (prizeAmt > 0) {
            weeklyPrizeBalance[token] = reserved + prizeAmt;
            totalPrizeFunded[token] += prizeAmt;
        }
        if (buybackAmt > 0) {
            totalBuybackFunded[token] += buybackAmt;
            SafeTransferLib.safeTransfer(token, buybackVault, buybackAmt);
            emit BuybackFunded(token, buybackAmt);
        }
        if (treasuryAmt > 0) {
            totalTreasuryRevenue[token] += treasuryAmt;
            SafeTransferLib.safeTransfer(token, treasury, treasuryAmt);
        }

        emit FeesDistributed(token, treasuryAmt, prizeAmt);
    }

    /// @notice Verifiably settles a weekly prize draw using a previously committed secret seed.
    function drawWeeklyWinnerWithReveal(address token, address winner, bytes32 secret)
        external
        onlyOwner
        nonReentrant
        returns (uint256 amountPaid)
    {
        bytes32 commitHash = drawCommitByToken[token];
        uint64 commitBlock = drawCommitBlockByToken[token];
        require(commitHash != bytes32(0), "NO_COMMIT");
        require(commitHash == keccak256(abi.encodePacked(secret)), "BAD_SECRET");
        require(block.number > commitBlock, "REVEAL_TOO_EARLY");
        require(block.number <= uint256(commitBlock) + 256, "COMMIT_EXPIRED");

        uint256 nextEp = epochByToken[token] + 1;
        bytes32 drawRef = keccak256(abi.encodePacked(secret, blockhash(commitBlock), token, nextEp));

        drawCommitByToken[token] = bytes32(0);
        drawCommitBlockByToken[token] = 0;

        return _executeDraw(token, winner, drawRef);
    }

    /// @notice Pays out the funded Weekly No-Loss Prize Pool for a given token to an eligible draw winner.
    function drawWeeklyWinner(address token, address winner, bytes32 drawRef)
        external
        onlyOwner
        nonReentrant
        returns (uint256 amountPaid)
    {
        return _executeDraw(token, winner, drawRef);
    }

    function _executeDraw(address token, address winner, bytes32 drawRef)
        internal
        returns (uint256 amountPaid)
    {
        uint256 readyAt = nextDrawAtByToken[token];
        if (readyAt == 0) readyAt = nextDrawAt;
        require(block.timestamp >= readyAt, "DRAW_NOT_READY");
        require(winner != address(0), "ZERO_WINNER");

        address vault = prizeVaultByToken[token];
        if (vault != address(0)) {
            require(IVaultEligibility(vault).isDrawEligible(winner), "WINNER_NOT_ELIGIBLE");
        }

        amountPaid = weeklyPrizeBalance[token];
        require(amountPaid > 0, "EMPTY_PRIZE_POOL");

        weeklyPrizeBalance[token] = 0;
        totalPrizePaid[token] += amountPaid;
        uint256 paidEpoch = epochByToken[token] + 1;
        epochByToken[token] = paidEpoch;
        if (paidEpoch >= epoch) epoch = paidEpoch + 1;
        nextDrawAtByToken[token] = block.timestamp + 7 days;

        SafeTransferLib.safeTransfer(token, winner, amountPaid);
        emit WeeklyPrizePaid(paidEpoch, token, winner, amountPaid, drawRef);
    }
}
