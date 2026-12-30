// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {SwiezBuyback} from "../src/SwiezBuyback.sol";
import {SwiezFaucet} from "../src/SwiezFaucet.sol";
import {SwiezLaunchpad} from "../src/SwiezLaunchpad.sol";
import {SwiezPioneer} from "../src/SwiezPioneer.sol";
import {SwiezPool} from "../src/SwiezPool.sol";
import {SwiezPoolFactory} from "../src/SwiezPoolFactory.sol";
import {SwiezRouter} from "../src/SwiezRouter.sol";
import {SwiezTestToken} from "../src/SwiezTestToken.sol";
import {SwiezTreasuryAndPrize} from "../src/SwiezTreasuryAndPrize.sol";
import {SwiezVault} from "../src/SwiezVault.sol";
import {WTTT} from "../src/WTTT.sol";

interface IERC20Basic {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
}

interface Vm {
    function envUint(string calldata key) external returns (uint256);
    function envOr(string calldata key, address defaultValue) external returns (address);
    function addr(uint256 privateKey) external pure returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
    function toString(address value) external pure returns (string memory);
    function writeFile(string calldata path, string calldata data) external;
}

/// @title DeployTeiza (Swiez V2.10 Devnet Full Stack)
/// @notice Single-broadcast V2.10 Devnet deployment using Official MYRC on TEIZA NEXA Devnet.
contract DeployTeiza {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address constant OFFICIAL_MYRC = 0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e;

    // Normalized USD scale for MYRC/USDC and MYRC/USDT StableSwap FX pools (A = 50)
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072; // 100_000 / 444_050 * 1e18
    uint256 constant USD6_SCALE = 1e30; // 1e18 * 1e12

    struct Deployed {
        address myrc;
        address usdc;
        address usdt;
        address teiza;
        address sukuk;
        address xaum;
        address wttt;
        address registry;
        address faucet;
        address pioneer;
        address router;
        address treasuryPrize;
        address buyback;
        address poolFactory;
        address launchpad;
        address poolMyrcUsdc;
        address poolMyrcUsdt;
        address poolTeizaMyrc;
        address poolTeizaUsdc;
        address poolSukukMyrc;
        address poolXaumMyrc;
        address vaultMyrc;
        address vaultSukuk;
        address vaultXaum;
    }

    function run() external {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        address myrcAddr = vm.envOr("OFFICIAL_MYRC", OFFICIAL_MYRC);
        IERC20Basic myrc = IERC20Basic(myrcAddr);

        require(myrc.balanceOf(deployer) >= 52_050 ether, "INSUFFICIENT_OFFICIAL_MYRC");

        vm.startBroadcast(deployerKey);

        Deployed memory d;
        d.myrc = myrcAddr;

        // 1. Canonical WTTT + Hardened Devnet Test Tokens (never replaces Official MYRC)
        d.wttt = address(new WTTT());
        SwiezTestToken usdcT = new SwiezTestToken("USD Coin", "USDC", 6, 10_000 * 1e6);
        SwiezTestToken usdtT = new SwiezTestToken("Tether USD", "USDT", 6, 10_000 * 1e6);
        SwiezTestToken teizaT = new SwiezTestToken("TEIZA Network Token", "TEIZA", 18, 5_000 ether);
        SwiezTestToken sukukT = new SwiezTestToken("Tokenized Wakalah Sukuk", "SUKUK", 18, 50 ether);
        SwiezTestToken xaumT = new SwiezTestToken("Allocated Gold Token", "XAUm", 18, 2 ether);

        d.usdc = address(usdcT);
        d.usdt = address(usdtT);
        d.teiza = address(teizaT);
        d.sukuk = address(sukukT);
        d.xaum = address(xaumT);

        // 2. ComplianceRegistry (Devnet self-verify enabled), Faucet, Pioneer V2.10, Router V2.10
        ComplianceRegistry reg = new ComplianceRegistry(true);
        reg.setVerified(deployer, true, "did:teiza:swiez-deployer");
        d.registry = address(reg);

        SwiezFaucet faucet = new SwiezFaucet(
            address(0), d.usdc, d.usdt, d.teiza, d.sukuk, d.xaum, d.registry
        );
        d.faucet = address(faucet);
        reg.setAuthorizedFaucet(d.faucet);

        usdcT.setMinter(d.faucet, true);
        usdtT.setMinter(d.faucet, true);
        teizaT.setMinter(d.faucet, true);
        sukukT.setMinter(d.faucet, true);
        xaumT.setMinter(d.faucet, true);

        SwiezPioneer pioneer = new SwiezPioneer();
        d.pioneer = address(pioneer);
        pioneer.setRequireRealActivityForReferral(true);
        pioneer.configurePointToken(d.myrc, 10 ether, 10 ether);
        pioneer.configurePointToken(d.usdc, 2 * 1e6, 2 * 1e6);
        pioneer.configurePointToken(d.usdt, 2 * 1e6, 2 * 1e6);
        pioneer.configurePointToken(d.teiza, 5 ether, 5 ether);
        pioneer.configurePointToken(d.sukuk, 0.05 ether, 0.05 ether);
        pioneer.configurePointToken(d.xaum, 0.002 ether, 0.002 ether);

        SwiezRouter router = new SwiezRouter();
        d.router = address(router);
        router.setPioneer(d.pioneer);
        router.setStrictVolumeGating(true);
        pioneer.setAuthorizedRouter(d.router);

        // 3. Treasury & Prize V2.10 (50% Treasury / 30% Prize / 20% Buyback) + Buyback
        SwiezTreasuryAndPrize tp = new SwiezTreasuryAndPrize(deployer, 5_000);
        d.treasuryPrize = address(tp);

        SwiezBuyback bb = new SwiezBuyback(d.router, d.myrc, d.teiza);
        d.buyback = address(bb);
        tp.setBuybackConfig(d.buyback, 2_000);
        tp.setBuybackAsset(d.myrc);

        // 4. All 6 Core V2.10 Liquidity Pools
        _deployPools(d, router, d.treasuryPrize, d.registry);

        // 5. All 3 V2.10 TWAB Prize Vaults (swMYRC, swSUKUK, swXAUm)
        _deployVaults(d, pioneer, tp, reg);

        // 6. V2.10 PoolFactory & Launchpad (Multi-Quote & Stock/RWA Pairing)
        _deployLaunchpad(d, reg);

        // 7. Mint Devnet test tokens & seed all 6 core pools using 52,000 Official MYRC
        usdcT.mint(deployer, 20_000 * 1e6);
        usdtT.mint(deployer, 10_000 * 1e6);
        teizaT.mint(deployer, 25_000 ether);
        sukukT.mint(deployer, 20 ether);
        xaumT.mint(deployer, 2 ether);

        uint256 deadline = block.timestamp + 30 minutes;
        _seedPool(myrc, usdcT, SwiezPool(d.poolMyrcUsdc), 22_000 ether, 4_954_400_000, deployer, deadline);
        _seedPool(myrc, usdtT, SwiezPool(d.poolMyrcUsdt), 12_000 ether, 2_702_400_000, deployer, deadline);
        _seedPool(teizaT, myrc, SwiezPool(d.poolTeizaMyrc), 5_362 ether, 10_000 ether, deployer, deadline);
        _seedPool(teizaT, usdcT, SwiezPool(d.poolTeizaUsdc), 10_000 ether, 4_200_000_000, deployer, deadline);
        _seedPool(sukukT, myrc, SwiezPool(d.poolSukukMyrc), 8.8 ether, 4_000 ether, deployer, deadline);
        _seedPool(xaumT, myrc, SwiezPool(d.poolXaumMyrc), 0.3412 ether, 4_000 ether, deployer, deadline);

        // 8. Seed 2 starter V2.10 launches (50 Official MYRC total launch fees)
        SwiezLaunchpad lp = SwiezLaunchpad(d.launchpad);
        myrc.approve(d.launchpad, 50 ether);
        lp.launchToken(
            "NEXA AI Index",
            "NXAI",
            '{"d":"Sovereign AI and compute index on TEIZA NEXA.","w":"https://teiza.com"}'
        );
        lp.launchToken(
            "ASEAN Trade Rail",
            "ATR",
            '{"d":"Digital Trade Corridor token backed by MYRC liquidity.","w":"https://teiza.com"}'
        );

        vm.stopBroadcast();

        _writeManifest(d);
    }

    function _deployPools(
        Deployed memory d,
        SwiezRouter router,
        address feeRecipient,
        address regAddr
    ) internal {
        SwiezPool pMyrcUsdc = new SwiezPool(
            d.myrc, d.usdc, 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        SwiezPool pMyrcUsdt = new SwiezPool(
            d.myrc, d.usdt, 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        SwiezPool pTeizaMyrc = new SwiezPool(
            d.teiza, d.myrc, 30, false, address(0), false, 0, 0, 0
        );
        SwiezPool pTeizaUsdc = new SwiezPool(
            d.teiza, d.usdc, 30, false, address(0), false, 0, 0, 0
        );
        SwiezPool pSukukMyrc = new SwiezPool(
            d.sukuk, d.myrc, 10, true, regAddr, false, 0, 0, 0
        );
        SwiezPool pXaumMyrc = new SwiezPool(
            d.xaum, d.myrc, 15, true, regAddr, false, 0, 0, 0
        );

        d.poolMyrcUsdc = address(pMyrcUsdc);
        d.poolMyrcUsdt = address(pMyrcUsdt);
        d.poolTeizaMyrc = address(pTeizaMyrc);
        d.poolTeizaUsdc = address(pTeizaUsdc);
        d.poolSukukMyrc = address(pSukukMyrc);
        d.poolXaumMyrc = address(pXaumMyrc);

        _bindPool(pMyrcUsdc, router, feeRecipient);
        _bindPool(pMyrcUsdt, router, feeRecipient);
        _bindPool(pTeizaMyrc, router, feeRecipient);
        _bindPool(pTeizaUsdc, router, feeRecipient);
        _bindPool(pSukukMyrc, router, feeRecipient);
        _bindPool(pXaumMyrc, router, feeRecipient);
    }

    function _deployVaults(
        Deployed memory d,
        SwiezPioneer pioneer,
        SwiezTreasuryAndPrize tp,
        ComplianceRegistry reg
    ) internal {
        SwiezVault vMyrc = new SwiezVault("Swiez MYRC Sovereign Vault", "swMYRC", d.myrc, 20_000);
        d.vaultMyrc = address(vMyrc);
        vMyrc.setPioneer(address(pioneer));
        vMyrc.setTreasuryPrize(address(tp));
        tp.setPrizeVault(d.myrc, d.vaultMyrc);

        SwiezVault vSukuk = new SwiezVault("Swiez Tokenized Sukuk Vault", "swSUKUK", d.sukuk, 25_000);
        d.vaultSukuk = address(vSukuk);
        vSukuk.setPioneer(address(pioneer));
        vSukuk.setTreasuryPrize(address(tp));
        vSukuk.setCompliance(address(reg), true);
        tp.setPrizeVault(d.sukuk, d.vaultSukuk);
        reg.setVerified(d.vaultSukuk, true, "did:teiza:swiez-vault-sukuk");

        SwiezVault vXaum = new SwiezVault("Swiez XAUm Gold Prize Vault", "swXAUm", d.xaum, 15_000);
        d.vaultXaum = address(vXaum);
        vXaum.setPioneer(address(pioneer));
        vXaum.setTreasuryPrize(address(tp));
        vXaum.setCompliance(address(reg), true);
        tp.setPrizeVault(d.xaum, d.vaultXaum);
        reg.setVerified(d.vaultXaum, true, "did:teiza:swiez-vault-xaum");
    }

    function _deployLaunchpad(Deployed memory d, ComplianceRegistry reg) internal {
        SwiezPoolFactory factory = new SwiezPoolFactory();
        d.poolFactory = address(factory);

        SwiezLaunchpad lp = new SwiezLaunchpad(
            d.myrc, d.treasuryPrize, d.poolFactory, d.router, d.registry
        );
        d.launchpad = address(lp);
        factory.setLaunchpad(d.launchpad);

        reg.setVerified(d.launchpad, true, "did:teiza:swiez-launchpad");
        reg.setVerified(d.treasuryPrize, true, "did:teiza:swiez-treasury");

        lp.configureQuoteAsset(
            d.usdc, true, false, 6, "USDC", 3_500e6, 11_000e6, 1_100e6, 1_100e6, 5e6, 100e6
        );
        lp.configureQuoteAsset(
            d.usdt, true, false, 6, "USDT", 3_500e6, 11_000e6, 1_100e6, 1_100e6, 5e6, 100e6
        );
        lp.configureQuoteAsset(
            d.teiza, true, false, 18, "TEIZA", 8_000 ether, 25_000 ether, 2_500 ether, 2_500 ether, 12 ether, 250 ether
        );
        lp.configureQuoteAsset(
            d.sukuk, true, true, 18, "SUKUK", 35 ether, 110 ether, 11 ether, 11 ether, 0.05 ether, 1 ether
        );
        lp.configureQuoteAsset(
            d.xaum, true, true, 18, "XAUm", 1.5 ether, 4.5 ether, 0.45 ether, 0.45 ether, 0.002 ether, 0.05 ether
        );
    }

    function _bindPool(SwiezPool pool, SwiezRouter router, address feeRecipient) internal {
        pool.setRouter(address(router));
        pool.setFeeRecipient(feeRecipient);
        router.registerPool(address(pool));
    }

    function _seedPool(
        IERC20Basic tokenA,
        IERC20Basic tokenB,
        SwiezPool pool,
        uint256 amtA,
        uint256 amtB,
        address recipient,
        uint256 deadline
    ) internal {
        tokenA.approve(address(pool), amtA);
        tokenB.approve(address(pool), amtB);
        pool.addLiquidity(amtA, amtB, amtA, amtB, recipient, deadline);
    }

    function _seedPool(
        IERC20Basic tokenA,
        SwiezTestToken tokenB,
        SwiezPool pool,
        uint256 amtA,
        uint256 amtB,
        address recipient,
        uint256 deadline
    ) internal {
        tokenA.approve(address(pool), amtA);
        tokenB.approve(address(pool), amtB);
        pool.addLiquidity(amtA, amtB, amtA, amtB, recipient, deadline);
    }

    function _seedPool(
        SwiezTestToken tokenA,
        IERC20Basic tokenB,
        SwiezPool pool,
        uint256 amtA,
        uint256 amtB,
        address recipient,
        uint256 deadline
    ) internal {
        tokenA.approve(address(pool), amtA);
        tokenB.approve(address(pool), amtB);
        pool.addLiquidity(amtA, amtB, amtA, amtB, recipient, deadline);
    }

    function _seedPool(
        SwiezTestToken tokenA,
        SwiezTestToken tokenB,
        SwiezPool pool,
        uint256 amtA,
        uint256 amtB,
        address recipient,
        uint256 deadline
    ) internal {
        tokenA.approve(address(pool), amtA);
        tokenB.approve(address(pool), amtB);
        pool.addLiquidity(amtA, amtB, amtA, amtB, recipient, deadline);
    }

    function _writeManifest(Deployed memory d) internal {
        string memory part1 = string(
            abi.encodePacked(
                "{\n",
                '  "version": "v2.10",\n',
                '  "chainId": 36854461,\n',
                '  "rpcUrl": "https://rpc.devnet.teiza.com",\n',
                '  "tokens": {\n',
                '    "MYRC": "', vm.toString(d.myrc), '",\n',
                '    "USDC": "', vm.toString(d.usdc), '",\n',
                '    "USDT": "', vm.toString(d.usdt), '",\n',
                '    "TEIZA": "', vm.toString(d.teiza), '",\n',
                '    "SUKUK": "', vm.toString(d.sukuk), '",\n',
                '    "XAUm": "', vm.toString(d.xaum), '"\n',
                "  },\n"
            )
        );
        string memory part2 = string(
            abi.encodePacked(
                '  "wttt": "', vm.toString(d.wttt), '",\n',
                '  "registry": "', vm.toString(d.registry), '",\n',
                '  "faucet": "', vm.toString(d.faucet), '",\n',
                '  "pioneer": "', vm.toString(d.pioneer), '",\n',
                '  "router": "', vm.toString(d.router), '",\n',
                '  "treasuryPrize": "', vm.toString(d.treasuryPrize), '",\n',
                '  "buyback": "', vm.toString(d.buyback), '",\n',
                '  "poolFactory": "', vm.toString(d.poolFactory), '",\n',
                '  "launchpad": "', vm.toString(d.launchpad), '",\n',
                '  "pools": {\n',
                '    "myrc-usdc": "', vm.toString(d.poolMyrcUsdc), '",\n',
                '    "myrc-usdt": "', vm.toString(d.poolMyrcUsdt), '",\n',
                '    "teiza-myrc": "', vm.toString(d.poolTeizaMyrc), '",\n',
                '    "teiza-usdc": "', vm.toString(d.poolTeizaUsdc), '",\n',
                '    "sukuk-myrc": "', vm.toString(d.poolSukukMyrc), '",\n',
                '    "xaum-myrc": "', vm.toString(d.poolXaumMyrc), '"\n',
                "  },\n",
                '  "vaults": {\n',
                '    "myrc-sovereign-vault": "', vm.toString(d.vaultMyrc), '",\n',
                '    "tokenized-sukuk-vault": "', vm.toString(d.vaultSukuk), '",\n',
                '    "xaum-gold-vault": "', vm.toString(d.vaultXaum), '"\n',
                "  }\n",
                "}\n"
            )
        );
        vm.writeFile("deployments/teiza-devnet.json", string(abi.encodePacked(part1, part2)));
    }
}
