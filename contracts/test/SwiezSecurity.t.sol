// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {SwiezFaucet} from "../src/SwiezFaucet.sol";
import {SwiezPioneer} from "../src/SwiezPioneer.sol";
import {SwiezPool} from "../src/SwiezPool.sol";
import {SwiezRouter} from "../src/SwiezRouter.sol";
import {SwiezTestToken} from "../src/SwiezTestToken.sol";
import {SwiezTreasuryAndPrize} from "../src/SwiezTreasuryAndPrize.sol";
import {SwiezVault} from "../src/SwiezVault.sol";
import {WTTT} from "../src/WTTT.sol";
import {TestBase} from "./TestBase.sol";

contract MaliciousReentrantToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    address public target;
    bytes public attackData;
    bool public armed;
    bool public attackSucceeded;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function arm(address _target, bytes calldata _data) external {
        target = _target;
        attackData = _data;
        armed = true;
        attackSucceeded = false;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        if (armed) {
            armed = false;
            (bool ok, ) = target.call(attackData);
            attackSucceeded = ok;
        }
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        if (armed) {
            armed = false;
            (bool ok, ) = target.call(attackData);
            attackSucceeded = ok;
        }
        return true;
    }
}

contract SwiezSecurityTest is TestBase {
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072; // 100_000 / 444_050 * 1e18
    uint256 constant USD6_SCALE = 1e30; // 1e18 * 1e12

    SwiezTestToken myrc;
    SwiezTestToken usdc;
    SwiezTestToken usdt;
    SwiezTestToken teiza;
    SwiezTestToken sukuk;
    SwiezTestToken xaum;

    ComplianceRegistry registry;
    SwiezFaucet faucet;
    SwiezPioneer pioneer;
    SwiezRouter router;
    SwiezTreasuryAndPrize treasuryPrize;
    SwiezPool openPool;
    SwiezPool gatedPool;
    SwiezVault vault;

    address treasury = address(0xFEE1);
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address attacker = address(0xBAD);

    function setUp() public {
        vm.warp(1_800_000_000);

        myrc = new SwiezTestToken("MYRC", "MYRC", 18, 25_000 ether);
        usdc = new SwiezTestToken("USDC", "USDC", 6, 10_000 * 1e6);
        usdt = new SwiezTestToken("USDT", "USDT", 6, 10_000 * 1e6);
        teiza = new SwiezTestToken("TEIZA", "TEIZA", 18, 5_000 ether);
        sukuk = new SwiezTestToken("SUKUK", "SUKUK", 18, 50 ether);
        xaum = new SwiezTestToken("XAUm", "XAUm", 18, 2 ether);

        registry = new ComplianceRegistry(true);
        faucet = new SwiezFaucet(
            address(myrc),
            address(usdc),
            address(usdt),
            address(teiza),
            address(sukuk),
            address(xaum),
            address(registry)
        );
        pioneer = new SwiezPioneer();
        router = new SwiezRouter();
        treasuryPrize = new SwiezTreasuryAndPrize(treasury, 6_000); // 60% treasury / 40% prize

        registry.setAuthorizedFaucet(address(faucet));
        registry.setVerified(address(this), true, "did:teiza:deployer");
        registry.setVerified(alice, true, "did:teiza:alice");
        myrc.setMinter(address(faucet), true);
        usdc.setMinter(address(faucet), true);
        usdt.setMinter(address(faucet), true);
        teiza.setMinter(address(faucet), true);
        sukuk.setMinter(address(faucet), true);
        xaum.setMinter(address(faucet), true);

        // MYRC/USDC StableSwap FX pool (A = 50)
        openPool = new SwiezPool(
            address(myrc),
            address(usdc),
            5,
            false,
            address(0),
            true,
            50,
            MYRC_SCALE,
            USD6_SCALE
        );
        // SUKUK/MYRC ERC-3643 constant-product pool
        gatedPool = new SwiezPool(
            address(sukuk),
            address(myrc),
            10,
            true,
            address(registry),
            false,
            0,
            0,
            0
        );
        vault = new SwiezVault("MYRC Vault", "swMYRC", address(myrc), 20_000);

        openPool.setRouter(address(router));
        gatedPool.setRouter(address(router));
        openPool.setFeeRecipient(address(treasuryPrize));
        gatedPool.setFeeRecipient(address(treasuryPrize));

        router.registerPool(address(openPool));
        router.registerPool(address(gatedPool));
        router.setPioneer(address(pioneer));
        pioneer.setAuthorizedRouter(address(router));

        myrc.mint(address(this), 2_000_000 ether);
        usdc.mint(address(this), 500_000 * 1e6);
        sukuk.mint(address(this), 1_000 ether);

        myrc.approve(address(openPool), type(uint256).max);
        usdc.approve(address(openPool), type(uint256).max);
        openPool.addLiquidity(444_050 ether, 100_000 * 1e6, 0, 0, address(this), block.timestamp + 60);

        sukuk.approve(address(gatedPool), type(uint256).max);
        myrc.approve(address(gatedPool), type(uint256).max);
        gatedPool.addLiquidity(500 ether, 227_350 ether, 0, 0, address(this), block.timestamp + 60);
    }

    function testFix_RouterAddLiquidityOnCompliancePoolVerifiedSucceedsAndUnverifiedReverts() public {
        // Verified user (alice) MUST succeed via router.addLiquidity on ERC-3643 gated pool!
        sukuk.mint(alice, 10 ether);
        myrc.mint(alice, 10_000 ether);
        vm.startPrank(alice);
        sukuk.approve(address(router), type(uint256).max);
        myrc.approve(address(router), type(uint256).max);
        (, , uint256 minted) = router.addLiquidity(
            address(sukuk),
            address(myrc),
            10 ether,
            10_000 ether,
            0,
            0,
            alice,
            block.timestamp + 60
        );
        vm.stopPrank();
        assertGt(minted, 0, "Verified user should receive LP shares via router");
        assertEq(gatedPool.shares(alice), minted, "Shares minted directly to alice");

        // Unverified attacker MUST revert with SSDID_REQUIRED
        sukuk.mint(attacker, 10 ether);
        myrc.mint(attacker, 10_000 ether);
        vm.startPrank(attacker);
        sukuk.approve(address(router), type(uint256).max);
        myrc.approve(address(router), type(uint256).max);
        vm.expectRevert(bytes("SSDID_REQUIRED"));
        router.addLiquidity(
            address(sukuk),
            address(myrc),
            10 ether,
            10_000 ether,
            0,
            0,
            attacker,
            block.timestamp + 60
        );
        vm.stopPrank();
    }

    function testRevenue_ProtocolFeeAccrualAnd60_40TreasuryPrizeSplit() public {
        uint256 swapIn = 100_000 ether; // 5 bps fee = 50 MYRC, 20% protocol cut = 10 MYRC
        myrc.mint(alice, swapIn);

        vm.startPrank(alice);
        myrc.approve(address(openPool), swapIn);
        openPool.swap(address(myrc), swapIn, 1, alice, block.timestamp + 60);
        vm.stopPrank();

        uint256 accrued = openPool.protocolFeesA();
        assertEq(accrued, 10 ether, "20% of 50 MYRC fee must accrue to protocolFeesA");

        // Pool balance must cover BOTH reserveA + protocolFeesA
        (uint256 rA, ) = openPool.getReserves();
        assertGe(myrc.balanceOf(address(openPool)), rA + accrued, "Reserves and protocol fees strictly isolated");

        // Collect & distribute 60% Treasury / 40% Weekly Prize Pool
        openPool.collectProtocolFees();
        assertEq(openPool.protocolFeesA(), 0, "protocolFeesA reset after collection");

        (uint256 tAmt, uint256 pAmt) = treasuryPrize.distribute(address(myrc));
        assertEq(tAmt, 6 ether, "60% goes directly to Treasury");
        assertEq(pAmt, 4 ether, "40% funds Weekly No-Loss Prize Pool");
        assertEq(myrc.balanceOf(treasury), 6 ether, "Treasury balance received");
        assertEq(treasuryPrize.weeklyPrizeBalance(address(myrc)), 4 ether, "Prize pool balance funded");

        // Cannot draw before 7 days
        bytes32 ep1Secret = keccak256("epoch1-secret");
        bytes32 ep1Commit = keccak256(abi.encodePacked(ep1Secret));
        treasuryPrize.commitDrawSeed(address(myrc), ep1Commit);
        vm.roll(block.number + 2);
        vm.expectRevert(bytes("DRAW_NOT_READY"));
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, ep1Secret);

        // Draw after 7 days succeeds via Commit-Reveal and pays winner
        vm.warp(block.timestamp + 7 days);
        treasuryPrize.commitDrawSeed(address(myrc), ep1Commit);
        vm.roll(block.number + 2);
        uint256 aliceBefore = myrc.balanceOf(alice);
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, ep1Secret);
        assertEq(myrc.balanceOf(alice) - aliceBefore, 4 ether, "Winner receives full weekly prize");
        assertEq(treasuryPrize.weeklyPrizeBalance(address(myrc)), 0, "Prize balance cleared");
        assertEq(treasuryPrize.epoch(), 2, "Epoch incremented");
    }

    function testSecurity_SkimNeverTouchesReservesOrProtocolFees() public {
        myrc.mint(alice, 10_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(openPool), 10_000 ether);
        openPool.swap(address(myrc), 10_000 ether, 1, alice, block.timestamp + 60);
        vm.stopPrank();

        // Donate 777 MYRC accidentally directly to pool
        myrc.mint(address(openPool), 777 ether);

        uint256 feesBefore = openPool.protocolFeesA();
        (uint256 rABefore, ) = openPool.getReserves();
        uint256 bobBefore = myrc.balanceOf(bob);

        (uint256 exA, ) = openPool.skim(bob);
        assertEq(exA, 777 ether, "Skim recovers exact donated excess only");
        assertEq(myrc.balanceOf(bob) - bobBefore, 777 ether, "Recipient received excess");
        assertEq(openPool.protocolFeesA(), feesBefore, "Protocol fees untouched");
        (uint256 rAAfter, ) = openPool.getReserves();
        assertEq(rAAfter, rABefore, "LP reserves untouched");
    }

    function testSecurity_Ownable2StepTransferAndAccept() public {
        treasuryPrize.transferOwnership(alice);
        assertEq(treasuryPrize.owner(), address(this), "Owner unchanged before accept");
        vm.prank(attacker);
        vm.expectRevert(bytes("NOT_PENDING_OWNER"));
        treasuryPrize.acceptOwnership();

        vm.prank(alice);
        treasuryPrize.acceptOwnership();
        assertEq(treasuryPrize.owner(), alice, "Ownership transferred after accept");
    }

    function testSecurity_WTTTWrapUnwrap() public {
        WTTT wttt = new WTTT();
        vm.deal(alice, 5 ether);
        vm.startPrank(alice);
        wttt.deposit{value: 2 ether}();
        assertEq(wttt.balanceOf(alice), 2 ether, "Wrapped balance mismatch");
        assertEq(wttt.totalSupply(), 2 ether, "Total supply tracks native balance");
        wttt.withdraw(1.25 ether);
        assertEq(wttt.balanceOf(alice), 0.75 ether, "Remaining WTTT mismatch");
        vm.stopPrank();
    }

    function testExploit_UnauthorizedMintReverts() public {
        vm.prank(attacker);
        vm.expectRevert(bytes("NOT_MINTER"));
        myrc.mint(attacker, 1_000_000 ether);
    }

    function testExploit_InflationAttackBlockedByMinimumLiquidity() public {
        SwiezPool fresh = new SwiezPool(
            address(myrc),
            address(usdc),
            5,
            false,
            address(0),
            false,
            0,
            0,
            0
        );
        myrc.approve(address(fresh), type(uint256).max);
        usdc.approve(address(fresh), type(uint256).max);

        vm.expectRevert(bytes("INSUFFICIENT_INITIAL_LIQUIDITY"));
        fresh.addLiquidity(1000, 1000, 0, 0, address(this), block.timestamp + 60);

        (, , uint256 minted) = fresh.addLiquidity(10_000, 10_000, 0, 0, address(this), block.timestamp + 60);
        assertEq(fresh.shares(fresh.DEAD_ADDRESS()), fresh.MINIMUM_LIQUIDITY(), "DEAD lock missing");
        assertEq(minted, 9_000, "Minted should subtract MINIMUM_LIQUIDITY");
    }

    function testExploit_OffRatioAddLiquidityNoExcessTheft() public {
        myrc.mint(alice, 10_000 ether);
        usdc.mint(alice, 10_000 * 1e6);

        uint256 usdcBefore = usdc.balanceOf(alice);
        vm.startPrank(alice);
        myrc.approve(address(openPool), type(uint256).max);
        usdc.approve(address(openPool), type(uint256).max);
        (uint256 usedA, uint256 usedB, ) = openPool.addLiquidity(
            10_000 ether,
            10_000 * 1e6,
            0,
            0,
            alice,
            block.timestamp + 60
        );
        vm.stopPrank();

        assertEq(usedA, 10_000 ether, "Should consume desired MYRC");
        assertTrue(usedB < 3_000 * 1e6, "Should NOT pull excess off-ratio USDC");
        assertEq(usdcBefore - usdc.balanceOf(alice), usedB, "Exact USDC delta must match usedB");
    }

    function testExploit_DustSwapCannotBypassFee() public {
        (uint256 out, uint256 fee) = openPool.quoteOut(address(myrc), 1);
        assertEq(fee, 1, "Round-up fee must be >= 1 wei");
        assertEq(out, 0, "Dust swap output must be 0");

        myrc.mint(alice, 100);
        vm.startPrank(alice);
        myrc.approve(address(openPool), 100);
        vm.expectRevert(bytes("DUST_INPUT"));
        openPool.swap(address(myrc), 1, 0, alice, block.timestamp + 60);
        vm.stopPrank();
    }

    function testExploit_ExpiredDeadlineReverts() public {
        myrc.mint(alice, 100 ether);
        vm.startPrank(alice);
        myrc.approve(address(openPool), 100 ether);
        vm.expectRevert(bytes("DEADLINE_EXPIRED"));
        openPool.swap(address(myrc), 100 ether, 0, alice, block.timestamp - 1);
        vm.stopPrank();
    }

    function testExploit_SlippageProtectionEnforced() public {
        myrc.mint(alice, 1000 ether);
        (uint256 quoted, ) = openPool.quoteOut(address(myrc), 1000 ether);
        vm.startPrank(alice);
        myrc.approve(address(openPool), 1000 ether);
        vm.expectRevert(bytes("SLIPPAGE_EXCEEDED"));
        openPool.swap(address(myrc), 1000 ether, quoted + 1, alice, block.timestamp + 60);
        vm.stopPrank();
    }

    function testExploit_ReentrancyOnPoolAndVaultBlocked() public {
        MaliciousReentrantToken mal = new MaliciousReentrantToken();
        SwiezTestToken good = new SwiezTestToken("GOOD", "GOOD", 18, 1000 ether);
        SwiezPool malPool = new SwiezPool(
            address(mal),
            address(good),
            30,
            false,
            address(0),
            false,
            0,
            0,
            0
        );
        SwiezVault malVault = new SwiezVault("Mal Vault", "swMAL", address(mal), 20_000);

        mal.mint(address(this), 1_000_000 ether);
        good.mint(address(this), 1_000_000 ether);
        mal.approve(address(malPool), type(uint256).max);
        good.approve(address(malPool), type(uint256).max);
        malPool.addLiquidity(100_000 ether, 100_000 ether, 0, 0, address(this), block.timestamp + 60);

        mal.arm(
            address(malPool),
            abi.encodeWithSelector(malPool.swap.selector, address(mal), 100 ether, 0, address(this), block.timestamp + 60)
        );
        malPool.swap(address(mal), 100 ether, 0, address(this), block.timestamp + 60);
        assertFalse(mal.attackSucceeded(), "Pool reentrancy MUST fail");

        mal.approve(address(malVault), type(uint256).max);
        mal.arm(
            address(malVault),
            abi.encodeWithSelector(malVault.deposit.selector, 100 ether, 0, block.timestamp + 60)
        );
        malVault.deposit(100 ether, 0, block.timestamp + 60);
        assertFalse(mal.attackSucceeded(), "Vault reentrancy MUST fail");
    }

    function testExploit_RevokedUserCannotSelfVerify() public {
        registry.revoke(attacker);
        assertFalse(registry.isVerified(attacker), "Attacker must be revoked");

        vm.prank(attacker);
        vm.expectRevert(bytes("ACCOUNT_REVOKED"));
        registry.selfVerifyDevnet(attacker);
    }

    function testExploit_SybilReferralGivesZeroPointsUntilActivity() public {
        vm.prank(alice);
        pioneer.bindReferral(bob);

        (, , uint64 refsBefore, uint256 ptsBefore, , ) = pioneer.profiles(bob);
        assertEq(refsBefore, 0, "Referral count must stay 0 before activity");
        assertEq(ptsBefore, 0, "Referral bonus must NOT pay before activity");

        vm.prank(bob);
        vm.expectRevert(bytes("MUTUAL_REFERRAL"));
        pioneer.bindReferral(alice);

        vm.prank(alice);
        pioneer.checkIn();

        (, , uint64 refsAfter, uint256 ptsAfter, , ) = pioneer.profiles(bob);
        assertEq(refsAfter, 1, "Referral count must increment after activity");
        assertEq(ptsAfter, pioneer.REFERRAL_BONUS(), "Bonus paid exactly once");
    }

    function testExploit_PausedVaultStillAllowsFullWithdrawal() public {
        myrc.mint(alice, 5000 ether);
        vm.startPrank(alice);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(5000 ether, 5000 ether, block.timestamp + 60);
        vm.stopPrank();

        vault.setPaused(true);

        myrc.mint(bob, 100 ether);
        vm.startPrank(bob);
        myrc.approve(address(vault), type(uint256).max);
        vm.expectRevert(bytes("DEPOSITS_PAUSED"));
        vault.deposit(100 ether, 0, block.timestamp + 60);
        vm.stopPrank();

        vm.prank(alice);
        vault.withdraw(5000 ether, block.timestamp + 60);
        assertEq(myrc.balanceOf(alice), 5000 ether, "Principal must be fully returned");
        assertEq(vault.prizeTicketsOf(alice), 0, "All prize tickets must be burned");
        assertEq(vault.totalPrizeTickets(), 0, "Total tickets must be 0");
    }

    function testExploit_FullVaultWithdrawZeroesTickets() public {
        myrc.mint(alice, 3333);
        vm.startPrank(alice);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(3333, 3333, block.timestamp + 60);
        vault.withdraw(1111, block.timestamp + 60);
        vault.withdraw(2222, block.timestamp + 60);
        vm.stopPrank();

        assertEq(vault.balanceOf(alice), 0, "Shares must be 0");
        assertEq(vault.prizeTicketsOf(alice), 0, "Zero phantom tickets allowed");
        assertEq(vault.totalPrizeTickets(), 0, "Global tickets must be 0");
    }

    // =========================================================================
    // V2.9 Vault TWAB, Commit-Reveal Draw & Pioneer V2 Anti-Sybil Tests
    // =========================================================================

    function testV29_VaultTwabAccumulator_AndMinHoldEligibility() public {
        myrc.mint(alice, 1_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(1_000 ether, 1_000 ether, block.timestamp + 60);
        vm.stopPrank();

        // 2x tickets = 2,000 ether
        assertEq(vault.prizeTicketsOf(alice), 2_000 ether, "Alice tickets should be 2,000 ether");
        assertTrue(!vault.isDrawEligible(alice), "Not eligible before 24h minHoldSeconds");
        assertEq(vault.eligibleTicketsOf(alice), 0, "Eligible tickets must be 0 during hold");

        vm.warp(block.timestamp + 12 hours);
        assertEq(
            vault.currentTicketSeconds(alice),
            2_000 ether * 12 hours,
            "TWAB ticket-seconds mismatch at 12h"
        );
        assertTrue(!vault.isDrawEligible(alice), "Still ineligible at 12h");

        vm.warp(block.timestamp + 12 hours);
        assertTrue(vault.isDrawEligible(alice), "Eligible after 24h");
        assertEq(vault.eligibleTicketsOf(alice), 2_000 ether, "Eligible tickets unlocked at 24h");
        assertEq(
            vault.currentTicketSeconds(alice),
            vault.currentTotalTicketSeconds(),
            "Single depositor matches total TWAB"
        );
    }

    function testV29_VaultFlashDepositSnipe_BlockedByDrawEligibility() public {
        treasuryPrize.setPrizeVault(address(myrc), address(vault));
        myrc.mint(address(treasuryPrize), 1_000 ether);
        treasuryPrize.distribute(address(myrc));

        myrc.mint(attacker, 1_000_000 ether);
        vm.startPrank(attacker);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(1_000_000 ether, 1_000_000 ether, block.timestamp + 60);
        vm.stopPrank();

        // Warp past weekly draw readyAt, NOT past attacker's 24h hold
        uint256 afterWeek = block.timestamp + 7 days;
        vm.warp(afterWeek);
        // Move attacker deposit to 10 minutes before draw
        vm.startPrank(attacker);
        vault.withdraw(1_000_000 ether, afterWeek + 60);
        vault.deposit(1_000_000 ether, 1_000_000 ether, afterWeek + 60);
        vm.stopPrank();

        bytes32 snipeSecret = keccak256("snipe-secret");
        treasuryPrize.commitDrawSeed(address(myrc), keccak256(abi.encodePacked(snipeSecret)));
        vm.roll(block.number + 2);
        vm.expectRevert(bytes("WINNER_NOT_ELIGIBLE"));
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), attacker, snipeSecret);
    }

    function testV29_VaultFullWithdrawResetsHoldWindow() public {
        myrc.mint(alice, 500 ether);
        vm.startPrank(alice);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(500 ether, 500 ether, block.timestamp + 60);
        uint256 afterHold = block.timestamp + 25 hours;
        vm.warp(afterHold);
        assertTrue(vault.isDrawEligible(alice), "Should be eligible after 25h");

        // Full exit resets depositedAt
        vault.withdraw(500 ether, afterHold + 60);
        assertEq(vault.depositedAt(alice), 0, "depositedAt must reset on full exit");
        assertTrue(!vault.isDrawEligible(alice), "Cannot be eligible with 0 balance");

        // Re-deposit restarts hold window
        vault.deposit(500 ether, 500 ether, afterHold + 60);
        vm.stopPrank();
        assertTrue(!vault.isDrawEligible(alice), "Hold window must restart on re-deposit");
    }

    function testV29_VaultPausedWithdraw_StillWorksAndSyncsTwab() public {
        myrc.mint(alice, 500 ether);
        vm.startPrank(alice);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(500 ether, 500 ether, block.timestamp + 60);
        vm.stopPrank();

        uint256 later = block.timestamp + 6 hours;
        vm.warp(later);
        vault.setPaused(true);

        vm.prank(alice);
        vault.withdraw(500 ether, later + 60);

        assertEq(myrc.balanceOf(alice), 500 ether, "Principal returned while paused");
        assertEq(
            vault.cumulativeTicketSeconds(alice),
            1_000 ether * 6 hours,
            "TWAB synced on paused withdraw"
        );
    }

    function testV29_TreasuryCommitReveal_VerifiableDrawSucceeds() public {
        treasuryPrize.setPrizeVault(address(myrc), address(vault));
        myrc.mint(address(treasuryPrize), 1_000 ether);
        treasuryPrize.distribute(address(myrc));

        myrc.mint(alice, 500 ether);
        vm.startPrank(alice);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(500 ether, 500 ether, block.timestamp + 60);
        vm.stopPrank();

        vm.warp(block.timestamp + 7 days);
        bytes32 secret = keccak256("swiez-week-1-secret");
        bytes32 commitHash = keccak256(abi.encodePacked(secret));

        treasuryPrize.commitDrawSeed(address(myrc), commitHash);
        vm.roll(block.number + 2);

        uint256 expectedPrize = treasuryPrize.weeklyPrizeBalance(address(myrc));
        uint256 balBefore = myrc.balanceOf(alice);
        uint256 paid = treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, secret);

        assertEq(paid, expectedPrize, "Paid exact funded prize balance");
        assertEq(myrc.balanceOf(alice) - balBefore, expectedPrize, "Alice received prize");
        assertTrue(treasuryPrize.drawCommitByToken(address(myrc)) == bytes32(0), "Commit cleared");
    }

    function testV29_TreasuryCommitReveal_RejectsBadSecretSameBlockAndIneligibleWinner() public {
        treasuryPrize.setPrizeVault(address(myrc), address(vault));
        myrc.mint(address(treasuryPrize), 1_000 ether);
        treasuryPrize.distribute(address(myrc));

        vm.warp(block.timestamp + 7 days);
        bytes32 secret = keccak256("valid-secret");
        bytes32 commitHash = keccak256(abi.encodePacked(secret));
        treasuryPrize.commitDrawSeed(address(myrc), commitHash);

        // Same block reveal must revert
        vm.expectRevert(bytes("REVEAL_TOO_EARLY"));
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, secret);

        vm.roll(block.number + 2);

        // Bad secret must revert
        vm.expectRevert(bytes("BAD_SECRET"));
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, keccak256("wrong"));

        // Ineligible winner (no deposit) must revert
        vm.expectRevert(bytes("WINNER_NOT_ELIGIBLE"));
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), bob, secret);
    }

    function testV29_PioneerVolumeGating_DustSwapEarnsZeroAndDoesNotActivateReferral() public {
        pioneer.setRequireRealActivityForReferral(true);
        pioneer.configurePointToken(address(myrc), 20 ether, 4 ether);

        vm.prank(alice);
        pioneer.bindReferral(bob);

        // Dust swap of 1 MYRC (< 20 MYRC minimum)
        myrc.mint(alice, 1 ether);
        address[] memory path = new address[](2);
        path[0] = address(myrc);
        path[1] = address(usdc);

        vm.startPrank(alice);
        myrc.approve(address(router), 1 ether);
        router.swapExactIn(path, 1 ether, 1, alice, block.timestamp + 60);
        vm.stopPrank();

        (, , , uint256 alicePts, , bool active) = pioneer.profiles(alice);
        (, , uint64 bobRefs, uint256 bobPts, , ) = pioneer.profiles(bob);
        assertEq(alicePts, 0, "Dust swap must earn 0 points");
        assertTrue(!active, "Dust swap must NOT activate referral");
        assertEq(bobRefs, 0, "Referrer count stays 0");
        assertEq(bobPts, 0, "Referrer bonus stays 0");
    }

    function testV29_PioneerVolumeGating_RealSwapAwardsVolumePointsAndCapsAt500() public {
        pioneer.setRequireRealActivityForReferral(true);
        pioneer.configurePointToken(address(myrc), 20 ether, 4 ether);

        vm.prank(alice);
        pioneer.bindReferral(bob);

        // 400 MYRC / 4 = 100 pts (activates referral!)
        myrc.mint(alice, 3_000 ether);
        address[] memory path = new address[](2);
        path[0] = address(myrc);
        path[1] = address(usdc);

        vm.startPrank(alice);
        myrc.approve(address(router), 3_000 ether);
        router.swapExactIn(path, 400 ether, 1, alice, block.timestamp + 60);
        vm.stopPrank();

        (, , , uint256 alicePts, , bool active) = pioneer.profiles(alice);
        (, , uint64 bobRefs, uint256 bobPts, , ) = pioneer.profiles(bob);
        assertEq(alicePts, 100, "400 MYRC at 4 MYRC/pt = 100 pts");
        assertTrue(active, "Real swap activates referral");
        assertEq(bobRefs, 1, "Referrer count increments");
        assertEq(bobPts, pioneer.REFERRAL_BONUS(), "Referrer bonus paid");

        // Second large swap (2,400 MYRC = 600 raw pts) must cap daily total at 500
        vm.prank(alice);
        router.swapExactIn(path, 2_400 ether, 1, alice, block.timestamp + 60);
        (, , , uint256 cappedPts, , ) = pioneer.profiles(alice);
        assertEq(cappedPts, pioneer.MAX_DAILY_SWAP_POINTS(), "Capped at 500/day");
    }

    function testV29_PioneerAntiSybil_CheckInDoesNotActivateReferralWhenRealActivityRequired() public {
        pioneer.setRequireRealActivityForReferral(true);

        vm.prank(alice);
        pioneer.bindReferral(bob);
        vm.prank(alice);
        pioneer.checkIn();

        (, , , uint256 alicePts, , bool active) = pioneer.profiles(alice);
        (, , uint64 bobRefs, uint256 bobPts, , ) = pioneer.profiles(bob);
        assertEq(alicePts, pioneer.CHECKIN_POINTS(), "Check-in still rewards streak user");
        assertTrue(!active, "Check-in must NOT activate referral when real activity required");
        assertEq(bobRefs, 0, "Sybil check-in cannot increment referralsCount");
        assertEq(bobPts, 0, "Sybil check-in cannot farm REFERRAL_BONUS");
    }

    function testV29_PioneerMultiRecorder_VaultDepositAndRouterAddLiquidityAwardPoints() public {
        // V2.10 anti-flash-farm: zero-fee withdrawable deposits (Vault deposit & LP add) MUST NOT grant instant points
        pioneer.setRequireRealActivityForReferral(true);
        pioneer.configurePointToken(address(myrc), 20 ether, 4 ether);
        pioneer.setAuthorizedRecorder(address(vault), true);
        vault.setPioneer(address(pioneer));

        vm.prank(alice);
        pioneer.bindReferral(bob);

        // 1. Vault deposit (200 MYRC -> 0 instant pts, referral NOT activated)
        myrc.mint(alice, 1_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(vault), 200 ether);
        vault.deposit(200 ether, 200 ether, block.timestamp + 60);
        vault.withdraw(200 ether, block.timestamp + 60);
        vm.stopPrank();

        (, , , uint256 ptsAfterVault, , bool activeAfterVault) = pioneer.profiles(alice);
        assertEq(ptsAfterVault, 0, "Flash vault deposit/withdraw must award 0 instant pts");
        assertTrue(!activeAfterVault, "Flash vault deposit must NOT activate referral");

        // 2. Router addLiquidity on MYRC/USDC pool (400 MYRC -> 0 instant pts)
        usdc.mint(alice, 100 * 1e6);
        vm.startPrank(alice);
        myrc.approve(address(router), 400 ether);
        usdc.approve(address(router), 100 * 1e6);
        router.addLiquidity(
            address(myrc),
            address(usdc),
            400 ether,
            100 * 1e6,
            0,
            0,
            alice,
            block.timestamp + 60
        );
        vm.stopPrank();

        (, , , uint256 ptsAfterLp, , bool activeAfterLp) = pioneer.profiles(alice);
        assertEq(ptsAfterLp, 0, "Zero-fee LP add must award 0 instant pts (no flash-LP farming)");
        assertTrue(!activeAfterLp, "Zero-fee LP add must NOT activate referral");
    }

    // =========================================================================
    // V2.10 Deep Audit Hardening Regression Tests
    // =========================================================================

    function testV210_Vault1WeiPreDepositTopUp_ResetsHoldWindow() public {
        myrc.mint(attacker, 1_000_000 ether + 1);
        vm.startPrank(attacker);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(1, 1, block.timestamp + 60);
        uint256 later = block.timestamp + 25 hours;
        vm.warp(later);
        assertTrue(vault.isDrawEligible(attacker), "1 wei aged >24h is initially eligible");

        // Whale tops up 1,000,000 MYRC right before draw -> weighted depositedAt resets to ~now!
        vault.deposit(1_000_000 ether, 1_000_000 ether, later + 60);
        vm.stopPrank();

        assertTrue(!vault.isDrawEligible(attacker), "Weighted top-up MUST block 1-wei pre-deposit snipe");
    }

    function testV210_VaultEpochTwab_ResetsOnDrawAdvanceEpoch() public {
        treasuryPrize.setPrizeVault(address(myrc), address(vault));
        vault.setTreasuryPrize(address(treasuryPrize));
        myrc.mint(address(treasuryPrize), 1_000 ether);
        treasuryPrize.distribute(address(myrc));

        myrc.mint(alice, 10_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(vault), type(uint256).max);
        vault.deposit(10_000 ether, 10_000 ether, block.timestamp + 60);
        vm.stopPrank();

        vm.warp(block.timestamp + 7 days);
        assertEq(vault.currentEpochTicketSeconds(alice), 20_000 ether * 7 days, "Epoch 1 TWAB matches full week");

        bytes32 s1 = keccak256("epoch-twab-1");
        treasuryPrize.commitDrawSeed(address(myrc), keccak256(abi.encodePacked(s1)));
        vm.roll(block.number + 2);
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, s1);

        assertEq(vault.currentEpoch(), 2, "Treasury draw must advance vault epoch");

        // Alice withdraws 9,999 MYRC leaving 1 MYRC -> Epoch 2 TWAB tracks ONLY 1 MYRC going forward!
        vm.prank(alice);
        vault.withdraw(9_999 ether, block.timestamp + 60);
        vm.warp(block.timestamp + 1 days);

        assertEq(
            vault.currentEpochTicketSeconds(alice),
            2 ether * 1 days,
            "Epoch 2 TWAB must NOT carry historical whale weight"
        );
    }

    function testV210_VaultComplianceGating_BlocksUnverifiedDepositAllowsRevokedWithdraw() public {
        SwiezVault gatedVault = new SwiezVault("Gated Sukuk Vault", "swSUKUK", address(sukuk), 25_000);
        gatedVault.setCompliance(address(registry), true);

        sukuk.mint(attacker, 10 ether);
        vm.startPrank(attacker);
        sukuk.approve(address(gatedVault), type(uint256).max);
        vm.expectRevert(bytes("SSDID_REQUIRED"));
        gatedVault.deposit(10 ether, 10 ether, block.timestamp + 60);
        vm.stopPrank();

        // Verified alice deposits, then gets revoked -> withdrawal MUST remain unstoppable!
        sukuk.mint(alice, 10 ether);
        vm.startPrank(alice);
        sukuk.approve(address(gatedVault), type(uint256).max);
        gatedVault.deposit(10 ether, 10 ether, block.timestamp + 60);
        vm.stopPrank();

        registry.revoke(alice);
        assertTrue(!registry.isVerified(alice), "Alice revoked");

        vm.prank(alice);
        gatedVault.withdraw(10 ether, block.timestamp + 60);
        assertEq(sukuk.balanceOf(alice), 10 ether, "Revoked user MUST still withdraw principal 1:1");
    }

    function testV210_RouterStrictVolumeGating_BlocksUnconfiguredDustSwapAndNeverReverts() public {
        router.setStrictVolumeGating(true);
        // usdt is NOT configured in pioneer.configurePointToken
        myrc.mint(alice, 1_000 ether);
        usdc.mint(alice, 100 * 1e6);
        address[] memory path = new address[](2);
        path[0] = address(myrc);
        path[1] = address(usdc);

        vm.startPrank(alice);
        myrc.approve(address(router), 1_000 ether);
        router.swapExactIn(path, 1 ether, 1, alice, block.timestamp + 60);
        vm.stopPrank();

        (, , , uint256 pts, , ) = pioneer.profiles(alice);
        assertEq(pts, 0, "Strict volume gating blocks unconfigured dust swaps");

        // Disable strict mode and de-authorize router on pioneer -> try/catch prevents swap DoS
        router.setStrictVolumeGating(false);
        pioneer.setAuthorizedRouter(address(0xDEAD));
        vm.prank(alice);
        uint256 out = router.swapExactIn(path, 100 ether, 1, alice, block.timestamp + 60);
        assertGt(out, 0, "Misconfigured pioneer must NEVER DoS router swaps");
    }

    function testV210_PoolRevokedLp_CanStillRemoveLiquidityToVerifiedRecipient() public {
        sukuk.mint(alice, 10 ether);
        myrc.mint(alice, 10_000 ether);
        vm.startPrank(alice);
        sukuk.approve(address(gatedPool), type(uint256).max);
        myrc.approve(address(gatedPool), type(uint256).max);
        (, , uint256 minted) = gatedPool.addLiquidity(10 ether, 10_000 ether, 0, 0, alice, block.timestamp + 60);
        vm.stopPrank();

        registry.revoke(alice);

        // Exiting to revoked self still reverts (recipient check protects ERC-3643 transfer rule)
        vm.prank(alice);
        vm.expectRevert(bytes("SSDID_REQUIRED"));
        gatedPool.removeLiquidity(minted, 0, 0, alice, block.timestamp + 60);

        // Exiting to verified recovery address SUCCEEDS (no permanent LP lock!)
        address recovery = address(0xC0FFEE);
        registry.setVerified(recovery, true, "did:teiza:recovery");
        vm.prank(alice);
        (uint256 outA, uint256 outB) = gatedPool.removeLiquidity(minted, 0, 0, recovery, block.timestamp + 60);
        assertGt(outA, 0, "Recovered tokenA");
        assertGt(outB, 0, "Recovered tokenB");
    }

    function testV210_PoolFxScale_EnforcesCooldownAnd5PctStepBound() public {
        uint256 oldA = openPool.scaleA();
        uint256 oldB = openPool.scaleB();

        // > 5% jump must revert
        vm.expectRevert(bytes("SCALE_STEP_TOO_LARGE"));
        openPool.setFxScale((oldA * 106) / 100, oldB);

        // Valid +3% update succeeds
        uint256 newA = (oldA * 103) / 100;
        openPool.setFxScale(newA, oldB);
        assertEq(openPool.scaleA(), newA, "scaleA updated");

        // Immediate second update reverts cooldown
        vm.expectRevert(bytes("SCALE_COOLDOWN"));
        openPool.setFxScale((newA * 101) / 100, oldB);

        // After 1 hour cooldown succeeds
        vm.warp(block.timestamp + 1 hours);
        openPool.setFxScale((newA * 101) / 100, oldB);
        assertEq(openPool.scaleA(), (newA * 101) / 100, "scaleA updated after cooldown");
    }
}
