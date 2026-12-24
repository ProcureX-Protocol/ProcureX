// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ProcureXBuyback} from "../src/ProcureXBuyback.sol";
import {ProcureXGraduatedPool} from "../src/ProcureXGraduatedPool.sol";
import {LaunchToken, ProcureXLaunchpad} from "../src/ProcureXLaunchpad.sol";
import {ProcureXPool} from "../src/ProcureXPool.sol";
import {ProcureXPoolFactory} from "../src/ProcureXPoolFactory.sol";
import {ProcureXRouter} from "../src/ProcureXRouter.sol";
import {ProcureXTestToken} from "../src/ProcureXTestToken.sol";
import {ProcureXTreasuryAndPrize} from "../src/ProcureXTreasuryAndPrize.sol";
import {TestBase} from "./TestBase.sol";

contract ProcureXLaunchpadTest is TestBase {
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072;
    uint256 constant USD6_SCALE = 1e30;

    ProcureXTestToken myrc;
    ProcureXTestToken usdc;
    ProcureXTestToken teiza;
    ProcureXTreasuryAndPrize treasuryPrize;
    ProcureXRouter router;
    ProcureXPoolFactory factory;
    ProcureXLaunchpad launchpad;
    ProcureXBuyback buyback;

    address treasury = address(0xFEE1);
    address creator = address(0xC001);
    address feeWallet = address(0xC002);
    address alice = address(0xA11CE);
    address bob = address(0xB0B);

    function setUp() public {
        vm.warp(1_800_000_000);
        myrc = new ProcureXTestToken("MYRC", "MYRC", 18, 25_000 ether);
        usdc = new ProcureXTestToken("USDC", "USDC", 6, 10_000 * 1e6);
        teiza = new ProcureXTestToken("TEIZA", "TEIZA", 18, 5_000 ether);
        treasuryPrize = new ProcureXTreasuryAndPrize(treasury, 6_000);
        router = new ProcureXRouter();

        // Seed MYRC/USDC StableSwap FX pool & TEIZA/MYRC pool on router
        ProcureXPool fxPool = new ProcureXPool(
            address(myrc), address(usdc), 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        ProcureXPool tzPool = new ProcureXPool(
            address(teiza), address(myrc), 30, false, address(0), false, 0, 0, 0
        );
        fxPool.setRouter(address(router));
        tzPool.setRouter(address(router));
        fxPool.setFeeRecipient(address(treasuryPrize));
        tzPool.setFeeRecipient(address(treasuryPrize));
        router.registerPool(address(fxPool));
        router.registerPool(address(tzPool));

        myrc.mint(address(this), 2_000_000 ether);
        usdc.mint(address(this), 500_000 * 1e6);
        teiza.mint(address(this), 500_000 ether);

        myrc.approve(address(fxPool), type(uint256).max);
        usdc.approve(address(fxPool), type(uint256).max);
        fxPool.addLiquidity(444_050 ether, 100_000 * 1e6, 0, 0, address(this), block.timestamp + 60);

        teiza.approve(address(tzPool), type(uint256).max);
        myrc.approve(address(tzPool), type(uint256).max);
        tzPool.addLiquidity(100_000 ether, 186_500 ether, 0, 0, address(this), block.timestamp + 60);

        factory = new ProcureXPoolFactory();
        launchpad = new ProcureXLaunchpad(
            address(myrc),
            address(treasuryPrize),
            address(factory),
            address(router)
        );
        factory.setLaunchpad(address(launchpad));

        buyback = new ProcureXBuyback(address(router), address(myrc), address(teiza));
    }

    function testV2_LaunchAndBuyAtomic_AntiSnipeDecay_And70_30CreatorFees() public {
        myrc.mint(creator, 2_025 ether);
        vm.startPrank(creator);
        myrc.approve(address(launchpad), 2_025 ether);
        (address token, uint256 creatorTokens) = launchpad.launchAndBuy(
            "NEXA AI Index",
            "NXAI",
            "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
            feeWallet,
            2_000 ether,
            block.timestamp + 60
        );
        vm.stopPrank();

        assertGt(creatorTokens, 0, "Atomic initial creator buy must deliver tokens");
        // Base 1% fee on 2,000 MYRC = 20 MYRC -> 70% = 14 MYRC to custom feeWallet
        assertEq(launchpad.claimableCreatorFees(feeWallet), 14 ether, "Creator gets 70% of 1% fee");

        // External sniper buying at t=0 pays 5% anti-snipe fee!
        assertEq(launchpad.currentBuyFeeBps(token), 500, "t=0 anti-snipe fee must be 500 bps (5%)");
        myrc.mint(alice, 1_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(launchpad), 1_000 ether);
        launchpad.buy(token, 1_000 ether, 1, block.timestamp + 60);
        vm.stopPrank();

        // Base 1% on 1,000 = 10 MYRC -> 70% = 7 MYRC to creator; extra 4% (40 MYRC) + 3 MYRC + 25 launchFee = 68 MYRC to TreasuryPrize!
        assertEq(launchpad.claimableCreatorFees(feeWallet), 21 ether, "Creator earns 7 MYRC from alice buy");
        assertEq(
            myrc.balanceOf(address(treasuryPrize)),
            25 ether + 6 ether + 43 ether,
            "Anti-snipe penalty + launch fee go 100% to TreasuryPrize"
        );

        // After 60 seconds, fee decays back to 1% (100 bps)
        vm.warp(block.timestamp + 61);
        assertEq(launchpad.currentBuyFeeBps(token), 100, "After 60s fee must be 100 bps (1%)");

        // Creator claims MYRC fees cleanly
        vm.prank(feeWallet);
        uint256 claimed = launchpad.claimCreatorFees();
        assertEq(claimed, 21 ether, "Claimed exact MYRC fees");
        assertEq(myrc.balanceOf(feeWallet), 21 ether, "feeWallet received clean MYRC");
    }

    function testV2_CreatorInitialBuyCapEnforced() public {
        myrc.mint(creator, 6_025 ether);
        vm.startPrank(creator);
        myrc.approve(address(launchpad), 6_025 ether);
        vm.expectRevert(bytes("EXCEEDS_CREATOR_CAP"));
        launchpad.launchAndBuy("Whale Token", "WHL", "", creator, 5_001 ether, block.timestamp + 60);
        vm.stopPrank();
    }

    function _launchAsCreator(string memory name_, string memory sym_, string memory meta_) internal returns (address) {
        myrc.mint(creator, 25 ether);
        vm.startPrank(creator);
        myrc.approve(address(launchpad), 25 ether);
        address token = launchpad.launchToken(name_, sym_, meta_);
        vm.stopPrank();
        return token;
    }

    function testV2_AutoGraduate_AndPostGradQuoteOnlyMyrcFees() public {
        address token = _launchAsCreator("ASEAN Trade Rail", "ATR", "Trade rail token");

        // Advance past anti-snipe window
        vm.warp(block.timestamp + 61);

        // Curve end spot price before graduation (target = 50,000 MYRC)
        uint256 virtualMyrc = launchpad.VIRTUAL_MYRC();
        uint256 lpReserve = launchpad.LP_RESERVE_SUPPLY();
        uint256 targetMyrc = launchpad.GRADUATION_TARGET_MYRC();
        uint256 endTokensRemaining = (launchpad.CURVE_SUPPLY() + lpReserve) * virtualMyrc / (virtualMyrc + targetMyrc) - lpReserve;
        uint256 totalHeldApprox = lpReserve + endTokensRemaining;
        uint256 expectedCurvePriceWad = ((virtualMyrc + targetMyrc) * 1e18) / totalHeldApprox;

        myrc.mint(alice, 51_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(launchpad), 51_000 ether);
        launchpad.buy(token, 51_000 ether, 1, block.timestamp + 60);
        vm.stopPrank();

        ProcureXLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertTrue(info.graduated, "Token must auto-graduate at >= 50,000 MYRC");
        ProcureXGraduatedPool pool = ProcureXGraduatedPool(info.graduatedPool);

        // 100% LP permanently locked at 0xdead & zero token dust left on launchpad
        assertEq(pool.shares(address(0xdead)), pool.totalShares(), "100% LP must be locked at 0xdead");
        assertEq(LaunchToken(token).balanceOf(address(launchpad)), 0, "Zero token dust left on launchpad");
        assertGt(LaunchToken(token).balanceOf(address(0xdead)), 0, "Excess uncirculated tokens burned to 0xdead");

        // Verify 0.00% graduation price continuity (within 1 bps = 0.01%)
        (uint256 rT, uint256 rM) = pool.getReserves();
        uint256 poolPriceWad = (rM * 1e18) / rT;
        uint256 diff = poolPriceWad > expectedCurvePriceWad
            ? poolPriceWad - expectedCurvePriceWad
            : expectedCurvePriceWad - poolPriceWad;
        assertLe(diff * 10_000 / expectedCurvePriceWad, 1, "Graduation opening price must match curve end within 1 bps");

        // Post-graduation BUY charges 1% fee strictly in MYRC (70/30 split)
        myrc.mint(bob, 1_000 ether);
        (uint256 qBuy, uint256 fBuy) = pool.quoteOut(address(myrc), 1_000 ether);
        assertEq(fBuy, 10 ether, "Post-grad buy fee = 1% MYRC");
        vm.startPrank(bob);
        myrc.approve(address(pool), 1_000 ether);
        uint256 gotTokens = pool.swap(address(myrc), 1_000 ether, qBuy, bob, block.timestamp + 60);
        vm.stopPrank();
        assertEq(gotTokens, qBuy, "Post-grad buy matches quoteOut exactly");
        assertEq(pool.creatorFeesMyrc(), 7 ether, "70% of buy fee to creator in MYRC");
        assertEq(pool.protocolFeesMyrc(), 3 ether, "30% of buy fee to protocol in MYRC");

        // Post-graduation SELL ALSO charges 1% fee strictly in MYRC (never in project token!)
        uint256 sellAmt = gotTokens / 2;
        (uint256 qSell, uint256 fSell) = pool.quoteOut(token, sellAmt);
        assertGt(fSell, 0, "Post-grad sell fee must be charged in MYRC");
        uint256 cBefore = pool.creatorFeesMyrc();
        vm.startPrank(bob);
        LaunchToken(token).approve(address(pool), sellAmt);
        uint256 gotMyrc = pool.swap(token, sellAmt, qSell, bob, block.timestamp + 60);
        vm.stopPrank();
        assertEq(gotMyrc, qSell, "Post-grad sell matches quoteOut exactly");
        assertGt(pool.creatorFeesMyrc(), cBefore, "Creator earns MYRC on sells too");

        // Verify strict MYRC solvency incl. isolated creator + protocol fees
        assertGe(
            myrc.balanceOf(address(pool)),
            rM + pool.creatorFeesMyrc() + pool.protocolFeesMyrc(),
            "Pool MYRC covers reserves + creatorFees + protocolFees"
        );

        // Claim creator fees cleanly in MYRC
        uint256 crBefore = myrc.balanceOf(creator);
        pool.claimCreatorFees();
        assertGt(myrc.balanceOf(creator), crBefore, "Creator receives clean MYRC payout");
    }

    function testV2_InstantLockedPool_PonsV3Mode() public {
        myrc.mint(creator, 10_025 ether);
        vm.startPrank(creator);
        myrc.approve(address(launchpad), type(uint256).max);

        // Below minimum liquidity reverts
        vm.expectRevert(bytes("BELOW_MIN_LIQUIDITY"));
        launchpad.launchInstantPool("Tiny", "TNY", "", feeWallet, 1_000 ether, block.timestamp + 60);

        // Valid V3 instant launch deploys straight into permanently locked ProcureXGraduatedPool
        (address token, address poolAddr) = launchpad.launchInstantPool(
            "Instant RWA",
            "IRWA",
            "ipfs://v3-meta",
            feeWallet,
            10_000 ether,
            block.timestamp + 60
        );
        vm.stopPrank();

        ProcureXLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertTrue(info.graduated && info.v3Instant, "Marked as V3 instant locked pool");
        ProcureXGraduatedPool pool = ProcureXGraduatedPool(poolAddr);
        assertEq(pool.shares(address(0xdead)), pool.totalShares(), "100% LP locked from block 1");

        // Tradable immediately with 70/30 MYRC creator fees
        myrc.mint(alice, 1_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(pool), 1_000 ether);
        uint256 out = pool.swap(address(myrc), 1_000 ether, 1, alice, block.timestamp + 60);
        vm.stopPrank();
        assertGt(out, 0, "Instant pool tradable from block 1");
        assertEq(pool.creatorFeesMyrc(), 7 ether, "Creator earns 70% MYRC immediately");
    }

    function testV2_AtomicZap_BuyWithUSDCViaStableSwapRouter() public {
        address token = _launchAsCreator("Zap Token", "ZAP", "Zap test");
        vm.warp(block.timestamp + 61);

        // Alice holds ONLY USDC -> buys ZAP in 1 atomic tx through StableSwap A=50 -> MYRC -> Curve!
        usdc.mint(alice, 1_000 * 1e6);
        vm.startPrank(alice);
        usdc.approve(address(launchpad), 1_000 * 1e6);
        uint256 gotZap = launchpad.buyWithToken(
            address(usdc),
            token,
            1_000 * 1e6,
            4_000 ether,
            1,
            block.timestamp + 60
        );
        vm.stopPrank();

        assertGt(gotZap, 0, "Atomic USDC->MYRC->ZAP zap succeeded");
        assertEq(usdc.balanceOf(address(launchpad)), 0, "Zero USDC dust in launchpad");
        assertEq(LaunchToken(token).balanceOf(alice), gotZap, "Alice received exact ZAP");
    }

    function testV2_6_GraduationOverBuyRefundsExcessMyrc() public {
        address token = _launchAsCreator("Refund Test", "RFD", "overbuy");
        vm.warp(block.timestamp + 61);

        myrc.mint(alice, 80_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(launchpad), 80_000 ether);
        launchpad.buy(token, 80_000 ether, 1, block.timestamp + 60);
        vm.stopPrank();

        ProcureXLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertTrue(info.graduated, "Graduated cleanly on overbuy");
        (, uint256 poolMyrc) = ProcureXGraduatedPool(info.graduatedPool).getReserves();
        assertEq(poolMyrc, 50_000 ether, "Pool seeded with exact 50,000 MYRC target");

        // Exact gross consumed = ceil(50_000 * 10000 / 9900) = ~50,505.05 MYRC; refund ~29,494.95 MYRC
        uint256 aliceRefund = myrc.balanceOf(alice);
        assertGt(aliceRefund, 29_494 ether, "Excess MYRC refunded to alice");
        assertLe(aliceRefund, 29_496 ether, "Exact fee charged only on consumed MYRC");
        assertEq(info.volumeMyrc, 80_000 ether - aliceRefund, "Volume records usedGross only");
    }

    function testV2_6_Opening60sMaxWalletCapEnforced() public {
        address token = _launchAsCreator("AntiWhale", "AWL", "cap");

        // At t=0, 1,500 MYRC buys > 50,000 tokens (5% max wallet) -> must revert
        myrc.mint(alice, 1_500 ether);
        vm.startPrank(alice);
        myrc.approve(address(launchpad), 1_500 ether);
        vm.expectRevert(bytes("EXCEEDS_OPENING_MAX_WALLET"));
        launchpad.buy(token, 1_500 ether, 1, block.timestamp + 60);

        // Smaller buy (500 MYRC) succeeds
        uint256 gotSmall = launchpad.buy(token, 500 ether, 1, block.timestamp + 60);
        assertGt(gotSmall, 0, "Small opening buy succeeds");
        assertLe(gotSmall, launchpad.MAX_WALLET_OPENING_WINDOW(), "Under 5% cap");

        // After 61s, max-wallet cap lifts
        uint256 tAfter = 1_800_000_000 + 61;
        vm.warp(tAfter);
        uint256 gotAfter = launchpad.buy(token, 1_000 ether, 1, tAfter + 60);
        assertGt(gotAfter, 0, "Large buy allowed after 60s");
        vm.stopPrank();
    }

    function testV2_6_AntiSpamLaunchFee_AndPaginatedGetLaunches() public {
        // Creator with zero MYRC cannot spam launch
        vm.prank(bob);
        vm.expectRevert();
        launchpad.launchToken("Spam", "SPM", "");

        uint256 tpBefore = myrc.balanceOf(address(treasuryPrize));
        _launchAsCreator("Token One", "TK1", "1");
        _launchAsCreator("Token Two", "TK2", "2");
        _launchAsCreator("Token Three", "TK3", "3");
        assertEq(myrc.balanceOf(address(treasuryPrize)) - tpBefore, 75 ether, "3 x 25 MYRC launch fees routed to TreasuryPrize");

        assertEq(launchpad.getLaunches(0, 2).length, 2, "Page 0 size 2");
        assertEq(launchpad.getLaunches(2, 5).length, 1, "Page 1 remainder 1");
        assertEq(launchpad.getLaunches(5, 5).length, 0, "Out-of-range offset returns empty");
    }

    function testV2_6_ReverseZap_SellToUSDC_CurveAndGraduated() public {
        address token = _launchAsCreator("TwoWayZap", "TWZ", "2way");
        vm.warp(block.timestamp + 61);

        // 1. Curve 2-way zap: USDC -> TWZ -> USDC
        usdc.mint(alice, 1_000 * 1e6);
        vm.startPrank(alice);
        usdc.approve(address(launchpad), 1_000 * 1e6);
        uint256 gotCurve = launchpad.buyWithToken(address(usdc), token, 1_000 * 1e6, 4_000 ether, 1, block.timestamp + 60);
        LaunchToken(token).approve(address(launchpad), gotCurve);
        uint256 usdcBackCurve = launchpad.sellToToken(token, address(usdc), gotCurve, 1, block.timestamp + 60);
        vm.stopPrank();
        assertGt(usdcBackCurve, 0, "Curve reverse zap returned USDC");
        assertEq(usdc.balanceOf(address(launchpad)), 0, "Zero USDC dust on launchpad");

        // 2. Graduate token & repeat 2-way zap on graduated pool
        myrc.mint(bob, 51_000 ether);
        vm.startPrank(bob);
        myrc.approve(address(launchpad), 51_000 ether);
        launchpad.buy(token, 51_000 ether, 1, block.timestamp + 60);
        vm.stopPrank();
        assertTrue(launchpad.getLaunch(token).graduated, "Token graduated");

        vm.startPrank(alice);
        usdc.approve(address(launchpad), type(uint256).max);
        uint256 gotGrad = launchpad.buyWithToken(address(usdc), token, 500 * 1e6, 2_000 ether, 1, block.timestamp + 60);
        LaunchToken(token).approve(address(launchpad), gotGrad);
        uint256 usdcBackGrad = launchpad.sellToToken(token, address(usdc), gotGrad, 1, block.timestamp + 60);
        vm.stopPrank();
        assertGt(usdcBackGrad, 0, "Graduated reverse zap returned USDC");
        assertEq(usdc.balanceOf(address(launchpad)), 0, "Zero USDC dust after graduated reverse zap");
    }

    function testV2_6_CreatorFeeRecipientRotation_AndCommunityPoolLP() public {
        myrc.mint(creator, 10_025 ether);
        vm.startPrank(creator);
        myrc.approve(address(launchpad), type(uint256).max);
        (address token, address poolAddr) = launchpad.launchInstantPool(
            "RotateLP", "RLP", "", creator, 10_000 ether, block.timestamp + 60
        );
        vm.stopPrank();

        ProcureXGraduatedPool pool = ProcureXGraduatedPool(poolAddr);

        // Unauthorized rotation reverts
        vm.prank(alice);
        vm.expectRevert(bytes("ONLY_CREATOR_RECIPIENT"));
        pool.updateCreatorFeeRecipient(feeWallet);

        // Authorized rotation succeeds
        vm.prank(creator);
        pool.updateCreatorFeeRecipient(feeWallet);
        assertEq(pool.creatorFeeRecipient(), feeWallet, "Rotated creator fee recipient");

        // Trade generates MYRC fees -> claim pays new feeWallet
        myrc.mint(alice, 1_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(pool), 1_000 ether);
        uint256 bought = pool.swap(address(myrc), 1_000 ether, 1, alice, block.timestamp + 60);
        vm.stopPrank();
        assertEq(pool.creatorFeesMyrc(), 7 ether, "70% MYRC fee accrued");
        pool.claimCreatorFees();
        assertEq(myrc.balanceOf(feeWallet), 7 ether, "New recipient received MYRC fees");

        // Community LP add & remove leaves 0xdead LP locked and fees isolated
        uint256 deadLocked = pool.shares(address(0xdead));
        vm.prank(alice);
        LaunchToken(token).transfer(bob, bought / 2);
        myrc.mint(bob, 5_000 ether);
        vm.startPrank(bob);
        LaunchToken(token).approve(address(pool), type(uint256).max);
        myrc.approve(address(pool), type(uint256).max);
        (, , uint256 minted) = pool.addLiquidity(bought / 2, 5_000 ether, 1, 1, bob, block.timestamp + 60);
        assertGt(minted, 0, "Community LP minted");
        (uint256 retT, uint256 retM) = pool.removeLiquidity(minted, 1, 1, bob, block.timestamp + 60);
        vm.stopPrank();
        assertGt(retT, 0, "Returned token LP");
        assertGt(retM, 0, "Returned MYRC LP");
        assertEq(pool.shares(address(0xdead)), deadLocked, "Initial 0xdead LP permanently untouched");
        assertEq(pool.protocolFeesMyrc(), 3 ether, "Protocol fees untouched by LP add/remove");
    }

    function testV2_6_TreasuryAutoBuybackThreeWaySplit() public {
        treasuryPrize.setSplit(5_000);
        treasuryPrize.setBuybackConfig(address(buyback), 2_000);

        myrc.mint(address(treasuryPrize), 10_000 ether);
        uint256 trBefore = myrc.balanceOf(treasury);
        (uint256 tAmt, uint256 pAmt) = treasuryPrize.distribute(address(myrc));
        assertEq(tAmt, 5_000 ether, "50% to treasury");
        assertEq(pAmt, 3_000 ether, "30% to weekly prize");
        assertEq(myrc.balanceOf(treasury) - trBefore, 5_000 ether, "Treasury received 5,000 MYRC");
        assertEq(treasuryPrize.weeklyPrizeBalance(address(myrc)), 3_000 ether, "Prize pool reserved 3,000 MYRC");
        assertEq(myrc.balanceOf(address(buyback)), 2_000 ether, "Buyback funded 2,000 MYRC");
        assertEq(treasuryPrize.totalBuybackFunded(address(myrc)), 2_000 ether, "Tracked buyback funding");

        vm.warp(block.timestamp + 2 hours);
        uint256 deadBefore = teiza.balanceOf(address(0xdead));
        uint256 burned = buyback.executeBuyback(2_000 ether, 1, block.timestamp + 60);
        assertGt(burned, 0, "Auto-funded buyback burned TEIZA");
        assertEq(teiza.balanceOf(address(0xdead)) - deadBefore, burned, "Exact burned TEIZA at 0xdead");
    }

    function testV2_BuybackAndBurnTWAP_MEVProtected() public {
        myrc.mint(address(buyback), 20_000 ether);
        vm.warp(block.timestamp + 2 hours);

        // Exceeding MEV cap reverts
        vm.expectRevert(bytes("AMOUNT_OUT_OF_BOUNDS"));
        buyback.executeBuyback(15_000 ether, 1, block.timestamp + 60);

        // Valid buyback buys TEIZA via ProcureXRouter and burns 100% to 0xdead
        uint256 deadBefore = teiza.balanceOf(address(0xdead));
        uint256 burned = buyback.executeBuyback(1_000 ether, 1, block.timestamp + 60);
        assertGt(burned, 0, "Must burn positive TEIZA");
        assertEq(teiza.balanceOf(address(0xdead)) - deadBefore, burned, "Exact tokens burned to 0xdead");

        // Second buyback immediately reverts due to cooldown
        vm.expectRevert(bytes("COOLDOWN_ACTIVE"));
        buyback.executeBuyback(1_000 ether, 1, block.timestamp + 60);

        // After 1 hour cooldown, buyback succeeds again
        vm.warp(block.timestamp + 1 hours);
        uint256 burned2 = buyback.executeBuyback(1_000 ether, 1, block.timestamp + 60);
        assertGt(burned2, 0, "Cooldown lifted cleanly");
    }

    function testFuzz_BondingCurveAndGraduatedPoolSolvency(uint96 rawBuy) public {
        uint256 buyAmt = bound(uint256(rawBuy), 100 ether, 45_000 ether);
        address token = _launchAsCreator("Fuzz V2", "FZV", "fuzz");
        vm.warp(block.timestamp + 61);

        myrc.mint(alice, buyAmt);
        vm.startPrank(alice);
        myrc.approve(address(launchpad), buyAmt);
        uint256 bought = launchpad.buy(token, buyAmt, 1, block.timestamp + 60);
        vm.stopPrank();

        ProcureXLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertGe(
            myrc.balanceOf(address(launchpad)),
            info.realMyrc + launchpad.claimableCreatorFees(creator),
            "Curve MYRC covers realMyrc + claimableCreatorFees"
        );
        assertEq(
            LaunchToken(token).balanceOf(address(launchpad)),
            info.tokensRemaining + launchpad.LP_RESERVE_SUPPLY(),
            "Curve token reserve exact match"
        );
        assertGt(bought, 0, "Positive tokens bought");
    }

    function testAudit_C1_BuybackKeeperGatedAndDustBlocked() public {
        myrc.mint(address(buyback), 2_000 ether);
        vm.warp(block.timestamp + 2 hours);

        // Unauthorized attacker cannot trigger buyback or grief cooldown
        vm.prank(alice);
        vm.expectRevert(bytes("ONLY_KEEPER"));
        buyback.executeBuyback(1_000 ether, 1, block.timestamp + 60);

        // Dust amount below minMyrcPerBuyback reverts
        vm.expectRevert(bytes("AMOUNT_OUT_OF_BOUNDS"));
        buyback.executeBuyback(1 ether, 1, block.timestamp + 60);

        // Authorized keeper succeeds with valid minTokensOut
        buyback.setKeeper(bob);
        vm.prank(bob);
        uint256 burned = buyback.executeBuyback(1_000 ether, 100 ether, block.timestamp + 60);
        assertGt(burned, 0, "Authorized keeper burned TEIZA");
    }

    function testAudit_C2_BuyWithTokenEnforcesMinMyrcFromZap() public {
        address token = _launchAsCreator("ZapGuard", "ZPG", "zap");
        vm.warp(block.timestamp + 61);

        usdc.mint(alice, 1_000 * 1e6);
        vm.startPrank(alice);
        usdc.approve(address(launchpad), 1_000 * 1e6);
        // Demand impossibly high Hop-1 MYRC output -> must revert
        vm.expectRevert(bytes("SLIPPAGE_EXCEEDED"));
        launchpad.buyWithToken(address(usdc), token, 1_000 * 1e6, 10_000 ether, 1, block.timestamp + 60);
        vm.stopPrank();
    }

    function testAudit_H2_GraduatedPoolOwnedByProtocolOwnerImmediately() public {
        myrc.mint(creator, 6_025 ether);
        vm.startPrank(creator);
        myrc.approve(address(launchpad), type(uint256).max);
        (, address poolAddr) = launchpad.launchInstantPool(
            "OwnerTest", "OWN", "", creator, 6_000 ether, block.timestamp + 60
        );
        vm.stopPrank();

        ProcureXGraduatedPool pool = ProcureXGraduatedPool(poolAddr);
        assertEq(pool.owner(), factory.owner(), "Graduated pool immediately owned by protocol owner");
        assertEq(pool.pendingOwner(), address(0), "No stranded pendingOwner");
    }

    function testAudit_H3_MultiTokenWeeklyPrizeDrawsDoNotLockEachOther() public {
        myrc.mint(address(treasuryPrize), 1_000 ether);
        usdc.mint(address(treasuryPrize), 500 * 1e6);
        treasuryPrize.distribute(address(myrc));
        treasuryPrize.distribute(address(usdc));

        vm.warp(block.timestamp + 8 days);
        uint256 paidMyrc = treasuryPrize.drawWeeklyWinner(address(myrc), alice, keccak256("myrc-w1"));
        assertGt(paidMyrc, 0, "MYRC weekly prize paid");

        // USDC draw in the exact same week must succeed independently
        uint256 paidUsdc = treasuryPrize.drawWeeklyWinner(address(usdc), bob, keccak256("usdc-w1"));
        assertGt(paidUsdc, 0, "USDC weekly prize paid without global lock");

        // Repeat MYRC draw immediately must revert
        vm.expectRevert(bytes("DRAW_NOT_READY"));
        treasuryPrize.drawWeeklyWinner(address(myrc), alice, keccak256("myrc-dup"));
    }

    function testAudit_L2_OpeningWindowCumulativeCapBlocksTransferBypass() public {
        address token = _launchAsCreator("AntiBypass", "ABP", "cap");

        // Buy ~40,000 tokens (under 50k cap)
        myrc.mint(alice, 2_000 ether);
        vm.startPrank(alice);
        myrc.approve(address(launchpad), 2_000 ether);
        uint256 got1 = launchpad.buy(token, 700 ether, 1, block.timestamp + 60);
        // Transfer all tokens to bob so balanceOf(alice) == 0
        LaunchToken(token).transfer(bob, got1);
        assertEq(LaunchToken(token).balanceOf(alice), 0, "Alice balance zeroed");
        // Second buy inside 60s window exceeds cumulative 50k opening cap -> reverts!
        vm.expectRevert(bytes("EXCEEDS_OPENING_MAX_WALLET"));
        launchpad.buy(token, 700 ether, 1, block.timestamp + 60);
        vm.stopPrank();
    }
}
