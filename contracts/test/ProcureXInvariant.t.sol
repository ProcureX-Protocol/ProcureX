// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {ProcureXPioneer} from "../src/ProcureXPioneer.sol";
import {ProcureXPool} from "../src/ProcureXPool.sol";
import {ProcureXRouter} from "../src/ProcureXRouter.sol";
import {ProcureXTestToken} from "../src/ProcureXTestToken.sol";
import {ProcureXTreasuryAndPrize} from "../src/ProcureXTreasuryAndPrize.sol";
import {ProcureXVault} from "../src/ProcureXVault.sol";
import {TestBase, Vm} from "./TestBase.sol";

contract ProcureXHandler {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    ProcureXTestToken public myrc;
    ProcureXTestToken public usdc;
    ProcureXPool public pool;
    ProcureXRouter public router;
    ProcureXVault public vault;

    address[] public actors;

    constructor(
        ProcureXTestToken _myrc,
        ProcureXTestToken _usdc,
        ProcureXPool _pool,
        ProcureXRouter _router,
        ProcureXVault _vault,
        address[] memory _actors
    ) {
        myrc = _myrc;
        usdc = _usdc;
        pool = _pool;
        router = _router;
        vault = _vault;
        actors = _actors;
    }

    function swapMyrcToUsdc(uint256 seed, uint96 rawAmt) external {
        address actor = actors[seed % actors.length];
        uint256 amt = 100 ether + (uint256(rawAmt) % 20_000 ether);
        if (amt > myrc.balanceOf(actor)) return;

        address[] memory path = new address[](2);
        path[0] = address(myrc);
        path[1] = address(usdc);

        vm.prank(actor);
        try router.swapExactIn(path, amt, 1, actor, block.timestamp + 60) {} catch {}
    }

    function swapUsdcToMyrc(uint256 seed, uint96 rawAmt) external {
        address actor = actors[seed % actors.length];
        uint256 amt = 25 * 1e6 + (uint256(rawAmt) % 5_000 * 1e6);
        if (amt > usdc.balanceOf(actor)) return;

        address[] memory path = new address[](2);
        path[0] = address(usdc);
        path[1] = address(myrc);

        vm.prank(actor);
        try router.swapExactIn(path, amt, 1, actor, block.timestamp + 60) {} catch {}
    }

    function vaultDeposit(uint256 seed, uint96 rawAmt) external {
        address actor = actors[seed % actors.length];
        uint256 amt = 1 ether + (uint256(rawAmt) % 10_000 ether);
        if (amt > myrc.balanceOf(actor)) return;
        vm.prank(actor);
        try vault.deposit(amt, amt, block.timestamp + 60) {} catch {}
    }

    function vaultWithdraw(uint256 seed, uint96 rawAmt) external {
        address actor = actors[seed % actors.length];
        uint256 shares = vault.balanceOf(actor);
        if (shares == 0) return;
        uint256 amt = 1 + (uint256(rawAmt) % shares);
        vm.prank(actor);
        try vault.withdraw(amt, block.timestamp + 60) {} catch {}
    }

    function collectFees() external {
        try pool.collectProtocolFees() {} catch {}
    }
}

contract ProcureXInvariantTest is TestBase {
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072;
    uint256 constant USD6_SCALE = 1e30;

    ProcureXTestToken myrc;
    ProcureXTestToken usdc;
    ProcureXTestToken sukuk;
    ComplianceRegistry registry;
    ProcureXPioneer pioneer;
    ProcureXRouter router;
    ProcureXTreasuryAndPrize treasuryPrize;
    ProcureXPool pool;
    ProcureXPool sukukPool;
    ProcureXVault vault;
    ProcureXHandler handler;

    address[] actors;

    function setUp() public {
        vm.warp(1_800_000_000);

        myrc = new ProcureXTestToken("MYRC", "MYRC", 18, 25_000 ether);
        usdc = new ProcureXTestToken("USDC", "USDC", 6, 10_000 * 1e6);
        sukuk = new ProcureXTestToken("SUKUK", "SUKUK", 18, 50 ether);
        registry = new ComplianceRegistry(true);
        pioneer = new ProcureXPioneer();
        router = new ProcureXRouter();
        treasuryPrize = new ProcureXTreasuryAndPrize(address(0xFEE), 6_000);

        registry.setVerified(address(this), true, "did:teiza:init");
        // StableSwap FX pool (A = 50)
        pool = new ProcureXPool(address(myrc), address(usdc), 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE);
        // Constant-product ERC-3643 pool
        sukukPool = new ProcureXPool(address(sukuk), address(myrc), 10, true, address(registry), false, 0, 0, 0);
        vault = new ProcureXVault("MYRC Vault", "pxMYRC", address(myrc), 20_000);

        pool.setRouter(address(router));
        sukukPool.setRouter(address(router));
        pool.setFeeRecipient(address(treasuryPrize));
        sukukPool.setFeeRecipient(address(treasuryPrize));
        router.registerPool(address(pool));
        router.registerPool(address(sukukPool));
        router.setPioneer(address(pioneer));
        pioneer.setAuthorizedRouter(address(router));

        myrc.mint(address(this), 2_000_000 ether);
        usdc.mint(address(this), 500_000 * 1e6);
        sukuk.mint(address(this), 1_000 ether);

        myrc.approve(address(pool), type(uint256).max);
        usdc.approve(address(pool), type(uint256).max);
        pool.addLiquidity(444_050 ether, 100_000 * 1e6, 0, 0, address(this), block.timestamp + 60);

        sukuk.approve(address(sukukPool), type(uint256).max);
        myrc.approve(address(sukukPool), type(uint256).max);
        sukukPool.addLiquidity(500 ether, 227_350 ether, 0, 0, address(this), block.timestamp + 60);

        for (uint256 i = 0; i < 10; i++) {
            address a = address(uint160(0x10000 + i));
            actors.push(a);
            registry.setVerified(a, true, "did:teiza:actor");
            myrc.mint(a, 100_000 ether);
            usdc.mint(a, 50_000 * 1e6);
            sukuk.mint(a, 50 ether);

            vm.startPrank(a);
            myrc.approve(address(pool), type(uint256).max);
            usdc.approve(address(pool), type(uint256).max);
            myrc.approve(address(router), type(uint256).max);
            usdc.approve(address(router), type(uint256).max);
            sukuk.approve(address(router), type(uint256).max);
            myrc.approve(address(vault), type(uint256).max);
            vm.stopPrank();
        }

        handler = new ProcureXHandler(myrc, usdc, pool, router, vault, actors);
    }

    function testFuzz_StableFXSwapMaintainsSolvencyAndFees(uint96 rawAmt) public {
        uint256 amountIn = bound(uint256(rawAmt), 100 ether, 120_000 ether);
        address trader = actors[0];
        myrc.mint(trader, amountIn);

        vm.prank(trader);
        pool.swap(address(myrc), amountIn, 1, trader, block.timestamp + 60);

        (uint256 rA, uint256 rB) = pool.getReserves();
        assertGe(myrc.balanceOf(address(pool)), rA + pool.protocolFeesA(), "Pool MYRC solvency + fee isolation");
        assertGe(usdc.balanceOf(address(pool)), rB + pool.protocolFeesB(), "Pool USDC solvency + fee isolation");
    }

    function testFuzz_AddRemoveLiquidityRoundtripNoValueCreation(uint96 rawAmtA) public {
        uint256 amtA = bound(uint256(rawAmtA), 1_000 ether, 100_000 ether);
        address lp = actors[1];
        myrc.mint(lp, amtA);
        usdc.mint(lp, 100_000 * 1e6);

        uint256 myrcBefore = myrc.balanceOf(lp);
        uint256 usdcBefore = usdc.balanceOf(lp);

        vm.startPrank(lp);
        (, , uint256 minted) = pool.addLiquidity(amtA, 100_000 * 1e6, 0, 0, lp, block.timestamp + 60);
        pool.removeLiquidity(minted, 0, 0, lp, block.timestamp + 60);
        vm.stopPrank();

        assertLe(myrc.balanceOf(lp), myrcBefore, "LP cannot mint free MYRC");
        assertLe(usdc.balanceOf(lp), usdcBefore, "LP cannot mint free USDC");
    }

    function testFuzz_VaultDepositWithdrawExactPrincipal(uint96 rawDeposit, uint96 rawWithdraw) public {
        uint256 dep = bound(uint256(rawDeposit), 1, 50_000 ether);
        uint256 wd = bound(uint256(rawWithdraw), 1, dep);
        address user = actors[2];

        uint256 beforeBal = myrc.balanceOf(user);
        vm.startPrank(user);
        vault.deposit(dep, dep, block.timestamp + 60);
        vault.withdraw(wd, block.timestamp + 60);
        vm.stopPrank();

        assertEq(vault.balanceOf(user), dep - wd, "Exact remaining shares");
        assertEq(myrc.balanceOf(user), beforeBal - (dep - wd), "Exact 1:1 principal accounting");
        assertGe(myrc.balanceOf(address(vault)), vault.totalAssets(), "Vault solvency");
    }

    function testStress_200Swaps50LPs50VaultOpsAcross10Actors() public {
        address[] memory pathAB = new address[](2);
        pathAB[0] = address(myrc);
        pathAB[1] = address(usdc);

        address[] memory pathBA = new address[](2);
        pathBA[0] = address(usdc);
        pathBA[1] = address(myrc);

        address[] memory pathMulti = new address[](3);
        pathMulti[0] = address(usdc);
        pathMulti[1] = address(myrc);
        pathMulti[2] = address(sukuk);

        for (uint256 i = 0; i < 200; i++) {
            address a = actors[i % 10];
            vm.startPrank(a);
            if (i % 5 == 0 && usdc.balanceOf(a) >= 200 * 1e6) {
                router.swapExactIn(pathMulti, 200 * 1e6, 1, a, block.timestamp + 60);
            } else if (i % 2 == 0 && myrc.balanceOf(a) >= 1_000 ether) {
                router.swapExactIn(pathAB, 1_000 ether, 1, a, block.timestamp + 60);
            } else if (usdc.balanceOf(a) >= 250 * 1e6) {
                router.swapExactIn(pathBA, 250 * 1e6, 1, a, block.timestamp + 60);
            }
            vm.stopPrank();
        }

        // Sweep & split accrued protocol revenue mid-stress
        pool.collectProtocolFees();
        sukukPool.collectProtocolFees();
        if (myrc.balanceOf(address(treasuryPrize)) > 0) {
            treasuryPrize.distribute(address(myrc));
        }

        for (uint256 i = 0; i < 50; i++) {
            address a = actors[i % 10];
            vm.startPrank(a);
            if (myrc.balanceOf(a) >= 2_000 ether && usdc.balanceOf(a) >= 1_000 * 1e6) {
                (, , uint256 minted) = pool.addLiquidity(1_000 ether, 1_000 * 1e6, 0, 0, a, block.timestamp + 60);
                if (i % 2 == 1 && minted > 0) {
                    pool.removeLiquidity(minted / 2, 0, 0, a, block.timestamp + 60);
                }
            }
            vm.stopPrank();
        }

        for (uint256 i = 0; i < 50; i++) {
            address a = actors[i % 10];
            vm.startPrank(a);
            if (i % 2 == 0 && myrc.balanceOf(a) >= 500 ether) {
                vault.deposit(500 ether, 500 ether, block.timestamp + 60);
            } else {
                uint256 sh = vault.balanceOf(a);
                if (sh > 0) {
                    vault.withdraw(sh / 2 == 0 ? sh : sh / 2, block.timestamp + 60);
                }
            }
            vm.stopPrank();
        }

        (uint256 fA, uint256 fB) = pool.getReserves();
        assertGe(myrc.balanceOf(address(pool)), fA + pool.protocolFeesA(), "Final pool MYRC solvency");
        assertGe(usdc.balanceOf(address(pool)), fB + pool.protocolFeesB(), "Final pool USDC solvency");
        assertEq(myrc.balanceOf(address(router)), 0, "Router must hold 0 MYRC");
        assertEq(usdc.balanceOf(address(router)), 0, "Router must hold 0 USDC");
        assertEq(sukuk.balanceOf(address(router)), 0, "Router must hold 0 SUKUK");
        assertGt(treasuryPrize.totalTreasuryRevenue(address(myrc)), 0, "Protocol MUST generate real revenue");
        assertGt(treasuryPrize.weeklyPrizeBalance(address(myrc)), 0, "Weekly prize pool funded by real fees");

        uint256 sumTickets;
        uint256 sumShares;
        for (uint256 i = 0; i < 10; i++) {
            sumTickets += vault.prizeTicketsOf(actors[i]);
            sumShares += vault.balanceOf(actors[i]);
        }
        assertEq(sumShares, vault.totalShares(), "Sum of vault shares mismatch");
        assertEq(sumTickets, vault.totalPrizeTickets(), "Sum of prize tickets mismatch");
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(handler);
    }

    function invariant_protocolSolvencyAndZeroDust() public view {
        (uint256 rA, uint256 rB) = pool.getReserves();
        assertGe(myrc.balanceOf(address(pool)), rA + pool.protocolFeesA(), "Invariant: Pool MYRC backed incl fees");
        assertGe(usdc.balanceOf(address(pool)), rB + pool.protocolFeesB(), "Invariant: Pool USDC backed incl fees");
        assertEq(myrc.balanceOf(address(router)), 0, "Invariant: Router MYRC zero dust");
        assertEq(usdc.balanceOf(address(router)), 0, "Invariant: Router USDC zero dust");
        assertEq(myrc.balanceOf(address(vault)), vault.totalAssets(), "Invariant: Vault 1:1 backed");
        assertEq(vault.totalAssets(), vault.totalShares(), "Invariant: Vault assets == shares");
    }
}
