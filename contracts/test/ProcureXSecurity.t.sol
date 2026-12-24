// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {ProcureXFaucet} from "../src/ProcureXFaucet.sol";
import {ProcureXPioneer} from "../src/ProcureXPioneer.sol";
import {ProcureXPool} from "../src/ProcureXPool.sol";
import {ProcureXRouter} from "../src/ProcureXRouter.sol";
import {ProcureXTestToken} from "../src/ProcureXTestToken.sol";
import {ProcureXTreasuryAndPrize} from "../src/ProcureXTreasuryAndPrize.sol";
import {ProcureXVault} from "../src/ProcureXVault.sol";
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

contract ProcureXSecurityTest is TestBase {
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072; // 100_000 / 444_050 * 1e18
    uint256 constant USD6_SCALE = 1e30; // 1e18 * 1e12

    ProcureXTestToken myrc;
    ProcureXTestToken usdc;
    ProcureXTestToken usdt;
    ProcureXTestToken teiza;
    ProcureXTestToken sukuk;
    ProcureXTestToken xaum;

    ComplianceRegistry registry;
    ProcureXFaucet faucet;
    ProcureXPioneer pioneer;
    ProcureXRouter router;
    ProcureXTreasuryAndPrize treasuryPrize;
    ProcureXPool openPool;
    ProcureXPool gatedPool;
    ProcureXVault vault;

    address treasury = address(0xFEE1);
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address attacker = address(0xBAD);

    function setUp() public {
        vm.warp(1_800_000_000);

        myrc = new ProcureXTestToken("MYRC", "MYRC", 18, 25_000 ether);
        usdc = new ProcureXTestToken("USDC", "USDC", 6, 10_000 * 1e6);
        usdt = new ProcureXTestToken("USDT", "USDT", 6, 10_000 * 1e6);
        teiza = new ProcureXTestToken("TEIZA", "TEIZA", 18, 5_000 ether);
        sukuk = new ProcureXTestToken("SUKUK", "SUKUK", 18, 50 ether);
        xaum = new ProcureXTestToken("XAUm", "XAUm", 18, 2 ether);

        registry = new ComplianceRegistry(true);
        faucet = new ProcureXFaucet(
            address(myrc),
            address(usdc),
            address(usdt),
            address(teiza),
            address(sukuk),
            address(xaum),
            address(registry)
        );
        pioneer = new ProcureXPioneer();
        router = new ProcureXRouter();
        treasuryPrize = new ProcureXTreasuryAndPrize(treasury, 6_000); // 60% treasury / 40% prize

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
        openPool = new ProcureXPool(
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
        gatedPool = new ProcureXPool(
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
        vault = new ProcureXVault("MYRC Vault", "pxMYRC", address(myrc), 20_000);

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
        vm.expectRevert(bytes("DRAW_NOT_READY"));
        treasuryPrize.drawWeeklyWinner(address(myrc), alice, keccak256("epoch1"));

        // Draw after 7 days succeeds and pays winner
        vm.warp(block.timestamp + 7 days);
        uint256 aliceBefore = myrc.balanceOf(alice);
        treasuryPrize.drawWeeklyWinner(address(myrc), alice, keccak256("epoch1"));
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
        ProcureXPool fresh = new ProcureXPool(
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
        ProcureXTestToken good = new ProcureXTestToken("GOOD", "GOOD", 18, 1000 ether);
        ProcureXPool malPool = new ProcureXPool(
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
        ProcureXVault malVault = new ProcureXVault("Mal Vault", "pxMAL", address(mal), 20_000);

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
}
