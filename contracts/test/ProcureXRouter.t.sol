// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {ProcureXPioneer} from "../src/ProcureXPioneer.sol";
import {ProcureXPool} from "../src/ProcureXPool.sol";
import {ProcureXRouter} from "../src/ProcureXRouter.sol";
import {ProcureXTestToken} from "../src/ProcureXTestToken.sol";
import {ProcureXTreasuryAndPrize} from "../src/ProcureXTreasuryAndPrize.sol";
import {TestBase} from "./TestBase.sol";

contract ProcureXRouterTest is TestBase {
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072; // 100_000 / 444_050 * 1e18
    uint256 constant USD6_SCALE = 1e30;

    ProcureXTestToken myrc;
    ProcureXTestToken usdc;
    ProcureXTestToken usdt;
    ProcureXTestToken teiza;
    ProcureXTestToken sukuk;
    ProcureXTestToken xaum;

    ComplianceRegistry registry;
    ProcureXPioneer pioneer;
    ProcureXRouter router;
    ProcureXTreasuryAndPrize treasuryPrize;

    address trader = address(0x1234);
    address referrer = address(0x5678);

    function setUp() public {
        vm.warp(1_800_000_000);

        myrc = new ProcureXTestToken("MYRC", "MYRC", 18, 25_000 ether);
        usdc = new ProcureXTestToken("USDC", "USDC", 6, 10_000 * 1e6);
        usdt = new ProcureXTestToken("USDT", "USDT", 6, 10_000 * 1e6);
        teiza = new ProcureXTestToken("TEIZA", "TEIZA", 18, 5_000 ether);
        sukuk = new ProcureXTestToken("SUKUK", "SUKUK", 18, 50 ether);
        xaum = new ProcureXTestToken("XAUm", "XAUm", 18, 2 ether);

        registry = new ComplianceRegistry(true);
        registry.setVerified(address(this), true, "did:teiza:lp");
        registry.setVerified(trader, true, "did:teiza:trader");

        pioneer = new ProcureXPioneer();
        router = new ProcureXRouter();
        treasuryPrize = new ProcureXTreasuryAndPrize(address(0xFEE), 6_000);
        router.setPioneer(address(pioneer));
        pioneer.setAuthorizedRouter(address(router));

        // StableSwap FX pools (A = 50)
        ProcureXPool pMyrcUsdc = new ProcureXPool(address(myrc), address(usdc), 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE);
        ProcureXPool pMyrcUsdt = new ProcureXPool(address(myrc), address(usdt), 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE);
        // Constant-product core & ERC-3643 pools
        ProcureXPool pTeizaMyrc = new ProcureXPool(address(teiza), address(myrc), 30, false, address(0), false, 0, 0, 0);
        ProcureXPool pSukukMyrc = new ProcureXPool(address(sukuk), address(myrc), 10, true, address(registry), false, 0, 0, 0);
        ProcureXPool pXaumMyrc = new ProcureXPool(address(xaum), address(myrc), 15, true, address(registry), false, 0, 0, 0);

        _bind(pMyrcUsdc);
        _bind(pMyrcUsdt);
        _bind(pTeizaMyrc);
        _bind(pSukukMyrc);
        _bind(pXaumMyrc);

        myrc.mint(address(this), 5_000_000 ether);
        usdc.mint(address(this), 1_000_000 * 1e6);
        usdt.mint(address(this), 1_000_000 * 1e6);
        teiza.mint(address(this), 1_000_000 ether);
        sukuk.mint(address(this), 2_000 ether);
        xaum.mint(address(this), 100 ether);

        _approveAndSeed(myrc, usdc, pMyrcUsdc, 444_050 ether, 100_000 * 1e6);
        _approveAndSeed(myrc, usdt, pMyrcUsdt, 444_050 ether, 100_000 * 1e6);
        _approveAndSeed(teiza, myrc, pTeizaMyrc, 100_000 ether, 186_500 ether);
        _approveAndSeed(sukuk, myrc, pSukukMyrc, 500 ether, 227_350 ether);
        _approveAndSeed(xaum, myrc, pXaumMyrc, 20 ether, 234_460 ether);
    }

    function _bind(ProcureXPool p) internal {
        p.setRouter(address(router));
        p.setFeeRecipient(address(treasuryPrize));
        router.registerPool(address(p));
    }

    function _approveAndSeed(
        ProcureXTestToken a,
        ProcureXTestToken b,
        ProcureXPool p,
        uint256 amtA,
        uint256 amtB
    ) internal {
        a.approve(address(p), amtA);
        b.approve(address(p), amtB);
        p.addLiquidity(amtA, amtB, 0, 0, address(this), block.timestamp + 60);
    }

    function testStableSwapFX_LowPriceImpactOnLargeTrade() public {
        // $20,000 FX swap (10% of $200K pool TVL!)
        // On x*y=k this loses ~16.7% (~$16,660 out). On StableSwap A=50 it clears at < 0.5% impact!
        uint256 amountIn = 88_810 ether; // ~$20,000 MYRC
        myrc.mint(trader, amountIn);

        address[] memory path = new address[](2);
        path[0] = address(myrc);
        path[1] = address(usdc);

        (uint256 quoted, uint256 feeBps) = router.quoteExactIn(path, amountIn);
        assertEq(feeBps, 5, "FX fee should be 5 bps");
        assertGe(quoted, 19_900 * 1e6, "StableSwap FX must return >= $19,900 (< 0.5% impact!)");

        vm.startPrank(trader);
        myrc.approve(address(router), amountIn);
        uint256 received = router.swapExactIn(path, amountIn, quoted, trader, block.timestamp + 60);
        vm.stopPrank();

        assertEq(received, quoted, "Execution must match StableSwap quoteExactIn to exact wei");
        assertEq(myrc.balanceOf(address(router)), 0, "Zero MYRC dust");
        assertEq(usdc.balanceOf(address(router)), 0, "Zero USDC dust");
    }

    function testSingleHop_ExactQuoteMatchAndZeroRouterDust() public {
        uint256 amountIn = 10_000 ether;
        myrc.mint(trader, amountIn);

        address[] memory path = new address[](2);
        path[0] = address(myrc);
        path[1] = address(usdc);

        (uint256 quoted, uint256 feeBps) = router.quoteExactIn(path, amountIn);
        assertEq(feeBps, 5, "FX fee should be 5 bps");

        vm.startPrank(trader);
        myrc.approve(address(router), amountIn);
        uint256 received = router.swapExactIn(path, amountIn, quoted, trader, block.timestamp + 60);
        vm.stopPrank();

        assertEq(received, quoted, "Execution must match quoteExactIn to exact wei");
        assertEq(usdc.balanceOf(trader), quoted, "Trader must receive exact USDC");
        assertEq(myrc.balanceOf(address(router)), 0, "Router must retain 0 MYRC");
        assertEq(usdc.balanceOf(address(router)), 0, "Router must retain 0 USDC");
    }

    function testMultiHop_UsdcToMyrcToSukuk_WithReferralActivation() public {
        uint256 amountIn = 1_000 * 1e6;
        usdc.mint(trader, amountIn);

        vm.prank(trader);
        pioneer.bindReferral(referrer);

        address[] memory path = new address[](3);
        path[0] = address(usdc);
        path[1] = address(myrc);
        path[2] = address(sukuk);

        (uint256 quoted, uint256 totalFeeBps) = router.quoteExactIn(path, amountIn);
        assertEq(totalFeeBps, 15, "2-hop fee should be 5 + 10 = 15 bps");
        assertGt(quoted, 0, "Quoted SUKUK must be > 0");

        vm.startPrank(trader);
        usdc.approve(address(router), amountIn);
        uint256 received = router.swapExactIn(path, amountIn, quoted, trader, block.timestamp + 60);
        vm.stopPrank();

        assertEq(received, quoted, "2-hop execution must match quoteExactIn exactly");
        assertEq(usdc.balanceOf(address(router)), 0, "Zero USDC dust");
        assertEq(myrc.balanceOf(address(router)), 0, "Zero MYRC dust");
        assertEq(sukuk.balanceOf(address(router)), 0, "Zero SUKUK dust");

        (, , , uint256 traderPts, , bool refActive) = pioneer.profiles(trader);
        assertEq(traderPts, 50, "2-hop swap awards 2 * 25 points");
        assertTrue(refActive, "Referral must activate after first router swap");

        (, , uint64 refCount, uint256 refPts, , ) = pioneer.profiles(referrer);
        assertEq(refCount, 1, "Referrer count must be 1");
        assertEq(refPts, pioneer.REFERRAL_BONUS(), "Referrer bonus must be paid");
    }

    function testMultiHop_UsdtToMyrcToXaumAndUsdcToTeiza() public {
        usdt.mint(trader, 5_000 * 1e6);
        usdc.mint(trader, 1_000 * 1e6);

        address[] memory p1 = new address[](3);
        p1[0] = address(usdt);
        p1[1] = address(myrc);
        p1[2] = address(xaum);
        (uint256 q1, ) = router.quoteExactIn(p1, 5_000 * 1e6);

        address[] memory p2 = new address[](3);
        p2[0] = address(usdc);
        p2[1] = address(myrc);
        p2[2] = address(teiza);
        (uint256 q2, ) = router.quoteExactIn(p2, 1_000 * 1e6);

        vm.startPrank(trader);
        usdt.approve(address(router), 5_000 * 1e6);
        uint256 r1 = router.swapExactIn(p1, 5_000 * 1e6, q1, trader, block.timestamp + 60);

        usdc.approve(address(router), 1_000 * 1e6);
        uint256 r2 = router.swapExactIn(p2, 1_000 * 1e6, q2, trader, block.timestamp + 60);
        vm.stopPrank();

        assertEq(r1, q1, "USDT->MYRC->XAUm exact match");
        assertEq(r2, q2, "USDC->MYRC->TEIZA exact match");
        assertEq(myrc.balanceOf(address(router)), 0, "Zero MYRC dust");
    }

    function testAudit_H1_ReverseComplianceMultiHop_SukukAndXaumToUsdc() public {
        sukuk.mint(trader, 5 ether);
        xaum.mint(trader, 1 ether);

        address[] memory p1 = new address[](3);
        p1[0] = address(sukuk);
        p1[1] = address(myrc);
        p1[2] = address(usdc);

        address[] memory p2 = new address[](3);
        p2[0] = address(xaum);
        p2[1] = address(myrc);
        p2[2] = address(usdc);

        (uint256 q1, ) = router.quoteExactIn(p1, 5 ether);

        vm.startPrank(trader);
        sukuk.approve(address(router), 5 ether);
        uint256 out1 = router.swapExactIn(p1, 5 ether, q1, trader, block.timestamp + 60);
        (uint256 q2, ) = router.quoteExactIn(p2, 1 ether);
        xaum.approve(address(router), 1 ether);
        uint256 out2 = router.swapExactIn(p2, 1 ether, q2, trader, block.timestamp + 60);
        vm.stopPrank();

        assertEq(out1, q1, "Verified SUKUK->MYRC->USDC succeeded");
        assertEq(out2, q2, "Verified XAUm->MYRC->USDC succeeded");

        // Unverified wallet must still revert SSDID_REQUIRED
        address unverified = address(0xDEAD123);
        sukuk.mint(unverified, 1 ether);
        vm.startPrank(unverified);
        sukuk.approve(address(router), 1 ether);
        vm.expectRevert(bytes("SSDID_REQUIRED"));
        router.swapExactIn(p1, 1 ether, 1, unverified, block.timestamp + 60);
        vm.stopPrank();
    }

    function testAudit_M4_PioneerDailySwapPointsCapped() public {
        // 30 swaps * 25 pts/hop = 750 raw, must cap at MAX_DAILY_SWAP_POINTS (500) without reverting swaps
        uint256 amt = 100 ether;
        myrc.mint(trader, amt * 30);
        address[] memory path = new address[](2);
        path[0] = address(myrc);
        path[1] = address(usdc);

        vm.startPrank(trader);
        myrc.approve(address(router), amt * 30);
        for (uint256 i = 0; i < 30; i++) {
            router.swapExactIn(path, amt, 1, trader, block.timestamp + 60);
        }
        vm.stopPrank();

        (, , , uint256 pts, , ) = pioneer.profiles(trader);
        assertEq(pts, pioneer.MAX_DAILY_SWAP_POINTS(), "Daily swap points strictly capped at 500");
    }
}
