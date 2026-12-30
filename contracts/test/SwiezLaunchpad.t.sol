// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {SwiezBuyback} from "../src/SwiezBuyback.sol";
import {SwiezGraduatedPool} from "../src/SwiezGraduatedPool.sol";
import {LaunchToken, SwiezLaunchpad} from "../src/SwiezLaunchpad.sol";
import {SwiezPool} from "../src/SwiezPool.sol";
import {SwiezPoolFactory} from "../src/SwiezPoolFactory.sol";
import {SwiezRouter} from "../src/SwiezRouter.sol";
import {SwiezTestToken} from "../src/SwiezTestToken.sol";
import {SwiezTreasuryAndPrize} from "../src/SwiezTreasuryAndPrize.sol";
import {TestBase} from "./TestBase.sol";

contract SwiezLaunchpadTest is TestBase {
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072;
    uint256 constant USD6_SCALE = 1e30;

    SwiezTestToken myrc;
    SwiezTestToken usdc;
    SwiezTestToken teiza;
    SwiezTestToken xaum;
    ComplianceRegistry registry;
    SwiezTreasuryAndPrize treasuryPrize;
    SwiezRouter router;
    SwiezPoolFactory factory;
    SwiezLaunchpad launchpad;
    SwiezBuyback buyback;

    address treasury = address(0xFEE1);
    address creator = address(0xC001);
    address feeWallet = address(0xC002);
    address alice = address(0xA11CE);
    address bob = address(0xB0B);

    function setUp() public {
        vm.warp(1_800_000_000);
        myrc = new SwiezTestToken("MYRC", "MYRC", 18, 25_000 ether);
        usdc = new SwiezTestToken("USDC", "USDC", 6, 10_000 * 1e6);
        teiza = new SwiezTestToken("TEIZA", "TEIZA", 18, 5_000 ether);
        xaum = new SwiezTestToken("XAUm", "XAUm", 18, 2 ether);
        registry = new ComplianceRegistry(false);
        treasuryPrize = new SwiezTreasuryAndPrize(treasury, 6_000);
        router = new SwiezRouter();

        // Seed MYRC/USDC StableSwap FX pool, TEIZA/MYRC pool & compliance-gated XAUm/MYRC pool on router
        SwiezPool fxPool = new SwiezPool(
            address(myrc), address(usdc), 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        SwiezPool tzPool = new SwiezPool(
            address(teiza), address(myrc), 30, false, address(0), false, 0, 0, 0
        );
        SwiezPool goldPool = new SwiezPool(
            address(xaum), address(myrc), 15, true, address(registry), false, 0, 0, 0
        );
        fxPool.setRouter(address(router));
        tzPool.setRouter(address(router));
        goldPool.setRouter(address(router));
        fxPool.setFeeRecipient(address(treasuryPrize));
        tzPool.setFeeRecipient(address(treasuryPrize));
        goldPool.setFeeRecipient(address(treasuryPrize));
        router.registerPool(address(fxPool));
        router.registerPool(address(tzPool));
        router.registerPool(address(goldPool));

        myrc.mint(address(this), 2_000_000 ether);
        usdc.mint(address(this), 500_000 * 1e6);
        teiza.mint(address(this), 500_000 ether);
        xaum.mint(address(this), 100 ether);

        registry.setVerified(address(this), true, "did:teiza:seed");
        registry.setVerified(address(treasuryPrize), true, "did:teiza:treasury");

        myrc.approve(address(fxPool), type(uint256).max);
        usdc.approve(address(fxPool), type(uint256).max);
        fxPool.addLiquidity(444_050 ether, 100_000 * 1e6, 0, 0, address(this), block.timestamp + 60);

        teiza.approve(address(tzPool), type(uint256).max);
        myrc.approve(address(tzPool), type(uint256).max);
        tzPool.addLiquidity(100_000 ether, 186_500 ether, 0, 0, address(this), block.timestamp + 60);

        xaum.approve(address(goldPool), type(uint256).max);
        myrc.approve(address(goldPool), type(uint256).max);
        goldPool.addLiquidity(20 ether, 234_400 ether, 0, 0, address(this), block.timestamp + 60);

        factory = new SwiezPoolFactory();
        launchpad = new SwiezLaunchpad(
            address(myrc),
            address(treasuryPrize),
            address(factory),
            address(router),
            address(registry)
        );
        factory.setLaunchpad(address(launchpad));
        registry.setVerified(address(launchpad), true, "did:teiza:launchpad");

        // Configure multi-quote assets (USDC 6 dec open, TEIZA 18 dec open, XAUm 18 dec compliance-gated)
        launchpad.configureQuoteAsset(
            address(usdc), true, false, 6, "USDC", 3_500 * 1e6, 11_000 * 1e6, 1_100 * 1e6, 1_100 * 1e6, 5 * 1e6, 100 * 1e6
        );
        launchpad.configureQuoteAsset(
            address(teiza), true, false, 18, "TEIZA", 8_000 ether, 25_000 ether, 2_500 ether, 2_500 ether, 12 ether, 250 ether
        );
        launchpad.configureQuoteAsset(
            address(xaum), true, true, 18, "XAUm", 15e17, 45e17, 45e16, 45e16, 2e15, 5e16
        );

        buyback = new SwiezBuyback(address(router), address(myrc), address(teiza));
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

        SwiezLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertTrue(info.graduated, "Token must auto-graduate at >= 50,000 MYRC");
        SwiezGraduatedPool pool = SwiezGraduatedPool(info.graduatedPool);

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

        // Valid V3 instant launch deploys straight into permanently locked SwiezGraduatedPool
        (address token, address poolAddr) = launchpad.launchInstantPool(
            "Instant RWA",
            "IRWA",
            "ipfs://v3-meta",
            feeWallet,
            10_000 ether,
            block.timestamp + 60
        );
        vm.stopPrank();

        SwiezLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertTrue(info.graduated && info.v3Instant, "Marked as V3 instant locked pool");
        SwiezGraduatedPool pool = SwiezGraduatedPool(poolAddr);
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

        SwiezLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertTrue(info.graduated, "Graduated cleanly on overbuy");
        (, uint256 poolMyrc) = SwiezGraduatedPool(info.graduatedPool).getReserves();
        assertEq(poolMyrc, 50_000 ether, "Pool seeded with exact 50,000 MYRC target");

        // Exact gross consumed = ceil(50_000 * 10000 / 9900) = ~50,505.05 MYRC; refund ~29,494.95 MYRC
        uint256 aliceRefund = myrc.balanceOf(alice);
        assertGt(aliceRefund, 29_494 ether, "Excess MYRC refunded to alice");
        assertLe(aliceRefund, 29_496 ether, "Exact fee charged only on consumed MYRC");
        assertEq(info.volumeQuote, 80_000 ether - aliceRefund, "Volume records usedGross only");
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

        SwiezGraduatedPool pool = SwiezGraduatedPool(poolAddr);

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

        // Valid buyback buys TEIZA via SwiezRouter and burns 100% to 0xdead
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

        SwiezLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertGe(
            myrc.balanceOf(address(launchpad)),
            info.realQuote + launchpad.claimableCreatorFees(creator),
            "Curve MYRC covers realQuote + claimableCreatorFees"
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

        SwiezGraduatedPool pool = SwiezGraduatedPool(poolAddr);
        assertEq(pool.owner(), factory.owner(), "Graduated pool immediately owned by protocol owner");
        assertEq(pool.pendingOwner(), address(0), "No stranded pendingOwner");
    }

    function testAudit_H3_MultiTokenWeeklyPrizeDrawsDoNotLockEachOther() public {
        myrc.mint(address(treasuryPrize), 1_000 ether);
        usdc.mint(address(treasuryPrize), 500 * 1e6);
        treasuryPrize.distribute(address(myrc));
        treasuryPrize.distribute(address(usdc));

        vm.warp(block.timestamp + 8 days);
        bytes32 sMyrc = keccak256("myrc-w1");
        treasuryPrize.commitDrawSeed(address(myrc), keccak256(abi.encodePacked(sMyrc)));
        bytes32 sUsdc = keccak256("usdc-w1");
        treasuryPrize.commitDrawSeed(address(usdc), keccak256(abi.encodePacked(sUsdc)));
        vm.roll(block.number + 2);

        uint256 paidMyrc = treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, sMyrc);
        assertGt(paidMyrc, 0, "MYRC weekly prize paid");

        // USDC draw in the exact same week must succeed independently
        uint256 paidUsdc = treasuryPrize.drawWeeklyWinnerWithReveal(address(usdc), bob, sUsdc);
        assertGt(paidUsdc, 0, "USDC weekly prize paid without global lock");

        // Repeat MYRC draw immediately must revert
        bytes32 sDup = keccak256("myrc-dup");
        treasuryPrize.commitDrawSeed(address(myrc), keccak256(abi.encodePacked(sDup)));
        vm.roll(block.number + 4);
        vm.expectRevert(bytes("DRAW_NOT_READY"));
        treasuryPrize.drawWeeklyWinnerWithReveal(address(myrc), alice, sDup);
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

    // =========================================================================
    // V2.8 MULTI-QUOTE & STOCK/RWA PAIRING SECURITY SUITE
    // =========================================================================

    function testV28_Usdc6Dec_CurveLaunch_Buy_Graduate_ZeroDrop_AndUsdcCreatorFees() public {
        usdc.mint(creator, 505 * 1e6);
        vm.startPrank(creator);
        usdc.approve(address(launchpad), type(uint256).max);
        (address token, ) = launchpad.launchAndBuyWithQuote(
            address(usdc),
            "ASEAN Dollar Synth",
            "ADS",
            "ipfs://ads",
            feeWallet,
            500 * 1e6,
            block.timestamp + 60
        );
        vm.stopPrank();

        assertEq(
            launchpad.claimableCreatorFeesByToken(feeWallet, address(usdc)),
            3_500_000,
            "Creator accrues USDC fees"
        );
        vm.warp(block.timestamp + 61);

        usdc.mint(alice, 15_000 * 1e6);
        vm.startPrank(alice);
        usdc.approve(address(launchpad), type(uint256).max);
        uint256 balBefore = usdc.balanceOf(alice);
        launchpad.buy(token, 15_000 * 1e6, 1, block.timestamp + 60);
        uint256 refund = usdc.balanceOf(alice);
        vm.stopPrank();

        assertGt(refund, 0, "Over-buy USDC refunded cleanly");
        assertGt(15_000 * 1e6, balBefore - refund, "Used only exact USDC needed");

        SwiezLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertTrue(info.graduated, "USDC curve graduated");
        assertEq(info.quoteToken, address(usdc), "Quote token is USDC");
        assertFalse(info.complianceGated, "USDC launch is open");
        SwiezGraduatedPool pool = SwiezGraduatedPool(info.graduatedPool);
        assertEq(pool.quoteToken(), address(usdc), "Pool quoteToken matches USDC");
        assertEq(pool.shares(address(0xdead)), pool.totalShares(), "100% LP burned at 0xdead");

        usdc.mint(bob, 500 * 1e6);
        vm.startPrank(bob);
        usdc.approve(info.graduatedPool, type(uint256).max);
        pool.swap(address(usdc), 500 * 1e6, 1, bob, block.timestamp + 60);
        vm.stopPrank();
        assertGt(pool.creatorFeesMyrc(), 0, "Post-grad creator fees accrued in USDC");

        vm.prank(feeWallet);
        uint256 claimed = launchpad.claimCreatorFeesFor(address(usdc));
        assertGt(claimed, 3_500_000, "Claimed native USDC fees from curve");
        assertEq(usdc.balanceOf(feeWallet), claimed, "USDC transferred cleanly to feeWallet");
    }

    function testV28_V3InstantPool_WithUsdcAndTeiza() public {
        usdc.mint(creator, 2_005 * 1e6);
        vm.startPrank(creator);
        usdc.approve(address(launchpad), type(uint256).max);
        (address t1, address p1) = launchpad.launchInstantPoolWithQuote(
            address(usdc), "USD Meme", "USDM", "", creator, 2_000 * 1e6, block.timestamp + 60
        );
        vm.stopPrank();

        assertTrue(launchpad.getLaunch(t1).v3Instant, "V3 USDC instant flag");
        assertEq(
            SwiezGraduatedPool(p1).shares(address(0xdead)),
            SwiezGraduatedPool(p1).totalShares(),
            "V3 USDC LP locked at 0xdead"
        );

        teiza.mint(creator, 3_012 ether);
        vm.startPrank(creator);
        teiza.approve(address(launchpad), type(uint256).max);
        (address t2, address p2) = launchpad.launchInstantPoolWithQuote(
            address(teiza), "TEIZA Index", "TZI", "", creator, 3_000 ether, block.timestamp + 60
        );
        vm.stopPrank();

        assertEq(launchpad.getLaunch(t2).quoteToken, address(teiza), "Quote is TEIZA");
        assertEq(SwiezGraduatedPool(p2).quoteToken(), address(teiza), "Pool quote is TEIZA");
    }

    function testV28_StockRwaQuote_ComplianceGating_BlocksUnverifiedOnCurveAndPool() public {
        xaum.mint(creator, 1 ether);
        xaum.mint(alice, 6 ether);
        xaum.mint(bob, 6 ether);
        registry.setVerified(creator, true, "did:teiza:creator");
        registry.setVerified(alice, true, "did:teiza:alice");

        vm.startPrank(bob);
        xaum.approve(address(launchpad), type(uint256).max);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        launchpad.launchAndBuyWithQuote(
            address(xaum), "Gold Blocked", "GBLK", "", bob, 0, block.timestamp + 60
        );
        vm.stopPrank();

        vm.startPrank(creator);
        xaum.approve(address(launchpad), type(uint256).max);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        launchpad.launchAndBuyWithQuote(
            address(xaum), "Gold AI", "AGAI", "", bob, 0, block.timestamp + 60
        );

        (address token, ) = launchpad.launchAndBuyWithQuote(
            address(xaum), "Aurelia Gold AI", "AGAI", "ipfs://agai", creator, 1e17, block.timestamp + 60
        );
        vm.stopPrank();

        vm.warp(block.timestamp + 61);
        vm.startPrank(bob);
        xaum.approve(address(launchpad), type(uint256).max);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        launchpad.buy(token, 1e17, 1, block.timestamp + 60);
        vm.stopPrank();

        vm.prank(creator);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        launchpad.updateCreatorFeeRecipient(token, bob);

        vm.startPrank(alice);
        xaum.approve(address(launchpad), type(uint256).max);
        launchpad.buy(token, 5 ether, 1, block.timestamp + 60);
        vm.stopPrank();

        address poolAddr = launchpad.getLaunch(token).graduatedPool;
        assertTrue(SwiezGraduatedPool(poolAddr).complianceGated(), "Graduated pool is gated");

        vm.startPrank(bob);
        xaum.approve(poolAddr, type(uint256).max);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        SwiezGraduatedPool(poolAddr).swap(address(xaum), 1e17, 1, bob, block.timestamp + 60);
        vm.stopPrank();

        vm.startPrank(alice);
        xaum.approve(poolAddr, type(uint256).max);
        uint256 out = SwiezGraduatedPool(poolAddr).swap(address(xaum), 1e17, 1, alice, block.timestamp + 60);
        assertGt(out, 0, "Verified swap succeeds on gated graduated pool");
        vm.stopPrank();

        registry.revoke(creator);
        vm.prank(creator);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        launchpad.claimCreatorFeesFor(address(xaum));

        registry.setVerified(creator, true, "did:teiza:creator-re");
        vm.prank(creator);
        uint256 claimed = launchpad.claimCreatorFeesFor(address(xaum));
        assertGt(claimed, 0, "Verified creator claimed XAUm fees");
    }

    function testV28_3HopAtomicZap_UsdcToXaumLaunchAndBack() public {
        registry.setVerified(creator, true, "did:teiza:creator");
        registry.setVerified(alice, true, "did:teiza:alice");
        xaum.mint(creator, 1e17);

        vm.startPrank(creator);
        xaum.approve(address(launchpad), type(uint256).max);
        (address token, ) = launchpad.launchAndBuyWithQuote(
            address(xaum), "Gold Zap", "GZAP", "", creator, 0, block.timestamp + 60
        );
        vm.stopPrank();

        vm.warp(block.timestamp + 61);
        usdc.mint(alice, 2_000 * 1e6);
        vm.startPrank(alice);
        usdc.approve(address(launchpad), type(uint256).max);
        uint256 bought = launchpad.buyWithToken(
            address(usdc), token, 1_000 * 1e6, 1e15, 1, block.timestamp + 60
        );
        assertGt(bought, 0, "3-hop USDC -> MYRC -> XAUm -> Token succeeded");

        LaunchToken(token).approve(address(launchpad), bought);
        uint256 usdcBack = launchpad.sellToToken(token, address(usdc), bought, 1, block.timestamp + 60);
        assertGt(usdcBack, 0, "3-hop Token -> XAUm -> MYRC -> USDC succeeded");
        vm.stopPrank();
    }

    function testV28_ImmutableCurveSnapshot_OwnerConfigChangeDoesNotBreakActiveLaunch() public {
        usdc.mint(creator, 100 * 1e6);
        vm.startPrank(creator);
        usdc.approve(address(launchpad), type(uint256).max);
        (address token, ) = launchpad.launchAndBuyWithQuote(
            address(usdc), "SnapShot", "SNAP", "", creator, 0, block.timestamp + 60
        );
        vm.stopPrank();

        launchpad.configureQuoteAsset(
            address(usdc), true, false, 6, "USDC", 1_000 * 1e6, 2_000 * 1e6, 500 * 1e6, 500 * 1e6, 2 * 1e6, 50 * 1e6
        );

        SwiezLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertEq(info.virtualQuote, 3_500 * 1e6, "Active launch virtualQuote unchanged");
        assertEq(info.graduationTarget, 11_000 * 1e6, "Active launch graduationTarget unchanged");
    }

    function testV28_DisableQuote_BlocksNewLaunches_AllowsActiveTradingAndClaims() public {
        usdc.mint(creator, 500 * 1e6);
        vm.startPrank(creator);
        usdc.approve(address(launchpad), type(uint256).max);
        (address token, ) = launchpad.launchAndBuyWithQuote(
            address(usdc), "ActiveUSDC", "AUSDC", "", creator, 100 * 1e6, block.timestamp + 60
        );
        vm.stopPrank();

        launchpad.setQuoteEnabled(address(usdc), false);

        vm.startPrank(creator);
        vm.expectRevert(bytes("QUOTE_DISABLED"));
        launchpad.launchAndBuyWithQuote(
            address(usdc), "Blocked", "BLK", "", creator, 0, block.timestamp + 60
        );
        vm.stopPrank();

        vm.warp(block.timestamp + 61);
        usdc.mint(alice, 200 * 1e6);
        vm.startPrank(alice);
        usdc.approve(address(launchpad), type(uint256).max);
        uint256 bought = launchpad.buy(token, 100 * 1e6, 1, block.timestamp + 60);
        assertGt(bought, 0, "Trading continues on disabled quote");
        vm.stopPrank();

        vm.prank(creator);
        uint256 claimed = launchpad.claimCreatorFeesFor(address(usdc));
        assertGt(claimed, 0, "Fee claims continue on disabled quote");
    }

    function testV28_TreasuryAndPrize_NonMyrcFeesNeverStrandInBuyback() public {
        treasuryPrize.setSplit(5_000);
        treasuryPrize.setBuybackConfig(address(buyback), 2_000);
        treasuryPrize.setBuybackAsset(address(myrc));

        myrc.mint(address(treasuryPrize), 1_000 ether);
        usdc.mint(address(treasuryPrize), 1_000 * 1e6);

        uint256 tMyrcBefore = myrc.balanceOf(treasury);
        uint256 bMyrcBefore = myrc.balanceOf(address(buyback));
        treasuryPrize.distribute(address(myrc));
        assertEq(myrc.balanceOf(treasury) - tMyrcBefore, 500 ether, "MYRC treasury = 50%");
        assertEq(myrc.balanceOf(address(buyback)) - bMyrcBefore, 200 ether, "MYRC buyback = 20%");
        assertEq(treasuryPrize.weeklyPrizeBalance(address(myrc)), 300 ether, "MYRC prize = 30%");

        uint256 tUsdcBefore = usdc.balanceOf(treasury);
        uint256 bUsdcBefore = usdc.balanceOf(address(buyback));
        treasuryPrize.distribute(address(usdc));
        assertEq(usdc.balanceOf(address(buyback)) - bUsdcBefore, 0, "USDC NEVER strands in Buyback");
        assertEq(usdc.balanceOf(treasury) - tUsdcBefore, 700 * 1e6, "USDC treasury = 70% (50+20)");
        assertEq(treasuryPrize.weeklyPrizeBalance(address(usdc)), 300 * 1e6, "USDC prize = 30%");
    }

    function testV28_MultiQuote_InvalidConfigBoundsRevert() public {
        vm.expectRevert(bytes("INVALID_DECIMALS"));
        launchpad.configureQuoteAsset(address(usdc), true, false, 5, "BAD", 100, 500, 50, 50, 1, 10);

        vm.expectRevert(bytes("INVALID_CURVE_PARAMS"));
        launchpad.configureQuoteAsset(address(usdc), true, false, 6, "BAD", 1000, 500, 50, 50, 1, 10);

        vm.expectRevert(bytes("INVALID_LAUNCH_FEE"));
        launchpad.configureQuoteAsset(address(usdc), true, false, 6, "BAD", 100, 500, 50, 50, 20, 10);

        SwiezLaunchpad noRegLp = new SwiezLaunchpad(
            address(myrc), address(treasuryPrize), address(factory), address(router), address(0)
        );
        vm.expectRevert(bytes("ZERO_REGISTRY"));
        noRegLp.configureQuoteAsset(address(xaum), true, true, 18, "XAUm", 1e18, 5e18, 1e18, 1e18, 1e15, 1e16);
    }

    function testV28_Fuzz_MultiDecimal6DecCurveSolvency(uint64 rawBuy) public {
        uint256 buyAmt = bound(uint256(rawBuy), 10 * 1e6, 9_500 * 1e6);
        usdc.mint(creator, 5 * 1e6);
        vm.startPrank(creator);
        usdc.approve(address(launchpad), type(uint256).max);
        (address token, ) = launchpad.launchAndBuyWithQuote(
            address(usdc), "Fuzz6", "FZ6", "", creator, 0, block.timestamp + 60
        );
        vm.stopPrank();

        vm.warp(block.timestamp + 61);
        usdc.mint(alice, buyAmt);
        vm.startPrank(alice);
        usdc.approve(address(launchpad), buyAmt);
        uint256 bought = launchpad.buy(token, buyAmt, 1, block.timestamp + 60);
        vm.stopPrank();

        SwiezLaunchpad.LaunchInfo memory info = launchpad.getLaunch(token);
        assertGe(
            usdc.balanceOf(address(launchpad)),
            info.realQuote + launchpad.claimableCreatorFeesByToken(creator, address(usdc)),
            "6-dec curve solvency invariant"
        );
        assertGt(bought, 0, "Positive 18-dec tokens from 6-dec USDC");
    }

    function testV210_LaunchpadZap_BlocksUnverifiedUserSwappingRegulatedTokenOnOpenLaunch() public {
        // Creator launches an OPEN (non-gated) MYRC-quoted meme token
        myrc.mint(creator, 25 ether);
        vm.startPrank(creator);
        myrc.approve(address(launchpad), 25 ether);
        (address openToken, ) = launchpad.launchAndBuy(
            "OpenMeme", "OMEME", "", creator, 0, block.timestamp + 60
        );
        vm.stopPrank();

        vm.warp(block.timestamp + 61);

        // Unverified attacker holds XAUm and tries buyWithToken(XAUm, openToken) through Launchpad Zap
        address unverified = address(0xBEEF99);
        xaum.mint(unverified, 1 ether);
        vm.startPrank(unverified);
        xaum.approve(address(launchpad), 1 ether);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        launchpad.buyWithToken(address(xaum), openToken, 0.1 ether, 1, 1, block.timestamp + 60);
        vm.stopPrank();

        // Verified alice buys openToken normally, then unverified recipient cannot sellToToken into XAUm
        myrc.mint(alice, 500 ether);
        vm.startPrank(alice);
        myrc.approve(address(launchpad), 500 ether);
        uint256 tokensBought = launchpad.buy(openToken, 500 ether, 1, block.timestamp + 60);
        LaunchToken(openToken).transfer(unverified, tokensBought);
        vm.stopPrank();

        vm.startPrank(unverified);
        LaunchToken(openToken).approve(address(launchpad), tokensBought);
        vm.expectRevert(bytes("COMPLIANCE_REQUIRED"));
        launchpad.sellToToken(openToken, address(xaum), tokensBought, 1, block.timestamp + 60);
        vm.stopPrank();

        // Verified alice CAN sellToToken into XAUm cleanly
        myrc.mint(alice, 200 ether);
        registry.setVerified(alice, true, "did:teiza:alice-zap");
        vm.startPrank(alice);
        myrc.approve(address(launchpad), 200 ether);
        uint256 aBought = launchpad.buy(openToken, 200 ether, 1, block.timestamp + 60);
        LaunchToken(openToken).approve(address(launchpad), aBought);
        uint256 xaumOut = launchpad.sellToToken(openToken, address(xaum), aBought, 1, block.timestamp + 60);
        vm.stopPrank();
        assertGt(xaumOut, 0, "Verified user can still Zap into regulated XAUm");
    }
}
