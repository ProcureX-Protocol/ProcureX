// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {ProcureXBuyback} from "../src/ProcureXBuyback.sol";
import {ProcureXLaunchpad} from "../src/ProcureXLaunchpad.sol";
import {ProcureXPioneer} from "../src/ProcureXPioneer.sol";
import {ProcureXPool} from "../src/ProcureXPool.sol";
import {ProcureXPoolFactory} from "../src/ProcureXPoolFactory.sol";
import {ProcureXRouter} from "../src/ProcureXRouter.sol";
import {ProcureXTreasuryAndPrize} from "../src/ProcureXTreasuryAndPrize.sol";
import {ProcureXVault} from "../src/ProcureXVault.sol";
import {WTTT} from "../src/WTTT.sol";

interface VmMainnet {
    function envUint(string calldata key) external returns (uint256);
    function envAddress(string calldata key) external returns (address);
    function envOr(string calldata key, address defaultValue) external returns (address);
    function envOr(string calldata key, uint256 defaultValue) external returns (uint256);
    function envOr(string calldata key, string calldata defaultValue) external returns (string memory);
    function addr(uint256 privateKey) external pure returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
    function toString(address value) external pure returns (string memory);
    function toString(uint256 value) external pure returns (string memory);
    function writeFile(string calldata path, string calldata data) external;
}

/// @title DeployMainnet (ProcureX V2.9 Production)
/// @notice Clean Mainnet deployment with ZERO test tokens and ZERO faucet.
///         - Deploys ComplianceRegistry with devnetSelfVerifyEnabled = false
///         - Deploys ProcureXPioneer V2 with volume-gated points & anti-Sybil referral gate
///         - Deploys ProcureXRouter V2.1 (volume-gated swap & LP activity hooks)
///         - Deploys ProcureXTreasuryAndPrize V2.9 (50/30/20 + TWAB + commit-reveal)
///         - Deploys ProcureXBuyback configured for KEEPER_WALLET
///         - Deploys core StableSwap & constant-product pools + optional ERC-3643 RWA pools
///         - Deploys TWAB Prize Vaults V2 (pxMYRC + optional pxSUKUK/pxXAUm)
///         - Deploys ProcureXPoolFactory V2.9 & ProcureXLaunchpad V2.9 (multi-quote)
///         - Initiates Ownable2Step transferOwnership(SAFE_MULTISIG) on every contract
contract DeployMainnet {
    VmMainnet constant vm = VmMainnet(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Normalized USD scale for MYRC/USDC and MYRC/USDT StableSwap FX pools (A = 50)
    uint256 constant MYRC_SCALE = 225_199_864_880_081_072; // 100_000 / 444_050 * 1e18
    uint256 constant USD6_SCALE = 1e30; // 1e18 * 1e12

    struct Config {
        address deployer;
        address safe;
        address keeper;
        address myrc;
        address usdc;
        address usdt;
        address teiza;
        address sukuk;
        address xaum;
        address wttt;
        uint256 chainId;
        string rpcUrl;
    }

    struct Deployed {
        address wttt;
        address registry;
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
        Config memory c = _loadConfig(deployerKey);

        vm.startBroadcast(deployerKey);

        Deployed memory d;
        d.wttt = c.wttt != address(0) ? c.wttt : address(new WTTT());

        // 1. Strict Mainnet ComplianceRegistry (self-verify DISABLED) & Pioneer V2
        ComplianceRegistry reg = new ComplianceRegistry(false);
        d.registry = address(reg);

        ProcureXPioneer pioneer = new ProcureXPioneer();
        d.pioneer = address(pioneer);
        pioneer.setRequireRealActivityForReferral(true);
        _configurePoints(pioneer, c);

        // 2. Frontier Router V2.1
        ProcureXRouter router = new ProcureXRouter();
        d.router = address(router);
        router.setPioneer(d.pioneer);
        pioneer.setAuthorizedRouter(d.router);

        // 3. Treasury & Prize V2.9 (50% Treasury -> Safe, 20% Buyback, 30% Prize) + Buyback
        ProcureXTreasuryAndPrize tp = new ProcureXTreasuryAndPrize(c.safe, 5_000);
        d.treasuryPrize = address(tp);

        ProcureXBuyback bb = new ProcureXBuyback(d.router, c.myrc, c.teiza);
        d.buyback = address(bb);
        bb.setKeeper(c.keeper);
        tp.setBuybackConfig(d.buyback, 2_000);
        tp.setBuybackAsset(c.myrc);

        // 4. Core Pools + Optional ERC-3643 RWA Pools
        _deployPools(c, d, router, tp, reg);

        // 5. TWAB Prize Vaults V2
        _deployVaults(c, d, pioneer, tp, reg);

        // 6. Launchpad V2.9 & Graduated Pool Factory V2.9
        _deployLaunchpad(c, d, reg);

        // 7. Initiate Ownable2Step handover to Safe multisig on every contract
        _transferAllOwnership(c.safe, d);

        vm.stopBroadcast();

        _writeManifest(c, d);
    }

    function _loadConfig(uint256 deployerKey) internal returns (Config memory c) {
        c.deployer = vm.addr(deployerKey);
        c.safe = vm.envAddress("SAFE_MULTISIG");
        c.keeper = vm.envAddress("KEEPER_WALLET");
        c.myrc = vm.envAddress("MAINNET_MYRC");
        c.usdc = vm.envAddress("MAINNET_USDC");
        c.usdt = vm.envAddress("MAINNET_USDT");
        c.teiza = vm.envAddress("MAINNET_TEIZA");
        c.wttt = vm.envOr("MAINNET_WTTT", address(0));
        c.sukuk = vm.envOr("MAINNET_SUKUK", address(0));
        c.xaum = vm.envOr("MAINNET_XAUM", address(0));
        c.chainId = vm.envOr("MAINNET_CHAIN_ID", uint256(block.chainid));
        c.rpcUrl = vm.envOr("MAINNET_RPC_URL", "");

        require(c.safe != address(0), "ZERO_SAFE_MULTISIG");
        require(c.keeper != address(0), "ZERO_KEEPER_WALLET");
        require(c.myrc != address(0), "ZERO_MAINNET_MYRC");
        require(c.usdc != address(0), "ZERO_MAINNET_USDC");
        require(c.usdt != address(0), "ZERO_MAINNET_USDT");
        require(c.teiza != address(0), "ZERO_MAINNET_TEIZA");
    }

    function _configurePoints(ProcureXPioneer pioneer, Config memory c) internal {
        pioneer.configurePointToken(c.myrc, 10 ether, 10 ether);
        pioneer.configurePointToken(c.usdc, 2 * 1e6, 2 * 1e6);
        pioneer.configurePointToken(c.usdt, 2 * 1e6, 2 * 1e6);
        pioneer.configurePointToken(c.teiza, 5 ether, 5 ether);
        if (c.sukuk != address(0)) {
            pioneer.configurePointToken(c.sukuk, 0.05 ether, 0.05 ether);
        }
        if (c.xaum != address(0)) {
            pioneer.configurePointToken(c.xaum, 0.002 ether, 0.002 ether);
        }
    }

    function _deployPools(
        Config memory c,
        Deployed memory d,
        ProcureXRouter router,
        ProcureXTreasuryAndPrize tp,
        ComplianceRegistry reg
    ) internal {
        ProcureXPool pMyrcUsdc = new ProcureXPool(
            c.myrc, c.usdc, 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        ProcureXPool pMyrcUsdt = new ProcureXPool(
            c.myrc, c.usdt, 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        ProcureXPool pTeizaMyrc = new ProcureXPool(
            c.teiza, c.myrc, 30, false, address(0), false, 0, 0, 0
        );
        ProcureXPool pTeizaUsdc = new ProcureXPool(
            c.teiza, c.usdc, 30, false, address(0), false, 0, 0, 0
        );

        d.poolMyrcUsdc = address(pMyrcUsdc);
        d.poolMyrcUsdt = address(pMyrcUsdt);
        d.poolTeizaMyrc = address(pTeizaMyrc);
        d.poolTeizaUsdc = address(pTeizaUsdc);

        _bindPool(pMyrcUsdc, router, address(tp));
        _bindPool(pMyrcUsdt, router, address(tp));
        _bindPool(pTeizaMyrc, router, address(tp));
        _bindPool(pTeizaUsdc, router, address(tp));

        if (c.sukuk != address(0)) {
            ProcureXPool pSukukMyrc = new ProcureXPool(
                c.sukuk, c.myrc, 10, true, address(reg), false, 0, 0, 0
            );
            d.poolSukukMyrc = address(pSukukMyrc);
            _bindPool(pSukukMyrc, router, address(tp));
        }

        if (c.xaum != address(0)) {
            ProcureXPool pXaumMyrc = new ProcureXPool(
                c.xaum, c.myrc, 15, true, address(reg), false, 0, 0, 0
            );
            d.poolXaumMyrc = address(pXaumMyrc);
            _bindPool(pXaumMyrc, router, address(tp));
        }
    }

    function _deployVaults(
        Config memory c,
        Deployed memory d,
        ProcureXPioneer pioneer,
        ProcureXTreasuryAndPrize tp,
        ComplianceRegistry reg
    ) internal {
        ProcureXVault vMyrc = new ProcureXVault("MYRC Sovereign Vault", "pxMYRC", c.myrc, 20_000);
        d.vaultMyrc = address(vMyrc);
        vMyrc.setPioneer(address(pioneer));
        pioneer.setAuthorizedRecorder(d.vaultMyrc, true);
        tp.setPrizeVault(c.myrc, d.vaultMyrc);

        if (c.sukuk != address(0)) {
            ProcureXVault vSukuk = new ProcureXVault("Tokenized Sukuk Vault", "pxSUKUK", c.sukuk, 25_000);
            d.vaultSukuk = address(vSukuk);
            vSukuk.setPioneer(address(pioneer));
            pioneer.setAuthorizedRecorder(d.vaultSukuk, true);
            tp.setPrizeVault(c.sukuk, d.vaultSukuk);
            reg.setVerified(d.vaultSukuk, true, "did:teiza:procurex-vault-sukuk");
        }

        if (c.xaum != address(0)) {
            ProcureXVault vXaum = new ProcureXVault("XAUm Gold Prize Vault", "pxXAUm", c.xaum, 15_000);
            d.vaultXaum = address(vXaum);
            vXaum.setPioneer(address(pioneer));
            pioneer.setAuthorizedRecorder(d.vaultXaum, true);
            tp.setPrizeVault(c.xaum, d.vaultXaum);
            reg.setVerified(d.vaultXaum, true, "did:teiza:procurex-vault-xaum");
        }
    }

    function _deployLaunchpad(Config memory c, Deployed memory d, ComplianceRegistry reg) internal {
        ProcureXPoolFactory factory = new ProcureXPoolFactory();
        d.poolFactory = address(factory);

        ProcureXLaunchpad lp = new ProcureXLaunchpad(
            c.myrc, d.treasuryPrize, d.poolFactory, d.router, d.registry
        );
        d.launchpad = address(lp);
        factory.setLaunchpad(d.launchpad);

        reg.setVerified(d.launchpad, true, "did:teiza:procurex-launchpad");
        reg.setVerified(d.treasuryPrize, true, "did:teiza:procurex-treasury");

        lp.configureQuoteAsset(
            c.usdc, true, false, 6, "USDC", 3_500e6, 11_000e6, 1_100e6, 1_100e6, 5e6, 100e6
        );
        lp.configureQuoteAsset(
            c.usdt, true, false, 6, "USDT", 3_500e6, 11_000e6, 1_100e6, 1_100e6, 5e6, 100e6
        );
        lp.configureQuoteAsset(
            c.teiza, true, false, 18, "TEIZA", 8_000 ether, 25_000 ether, 2_500 ether, 2_500 ether, 12 ether, 250 ether
        );

        if (c.sukuk != address(0)) {
            lp.configureQuoteAsset(
                c.sukuk, true, true, 18, "SUKUK", 35 ether, 110 ether, 11 ether, 11 ether, 0.05 ether, 1 ether
            );
        }
        if (c.xaum != address(0)) {
            lp.configureQuoteAsset(
                c.xaum, true, true, 18, "XAUm", 1.5 ether, 4.5 ether, 0.45 ether, 0.45 ether, 0.002 ether, 0.05 ether
            );
        }
    }

    function _bindPool(ProcureXPool pool, ProcureXRouter router, address feeRecipient) internal {
        pool.setRouter(address(router));
        pool.setFeeRecipient(feeRecipient);
        router.registerPool(address(pool));
    }

    function _transferAllOwnership(address safe, Deployed memory d) internal {
        ComplianceRegistry(d.registry).transferOwnership(safe);
        ProcureXPioneer(d.pioneer).transferOwnership(safe);
        ProcureXRouter(d.router).transferOwnership(safe);
        ProcureXTreasuryAndPrize(d.treasuryPrize).transferOwnership(safe);
        ProcureXBuyback(d.buyback).transferOwnership(safe);
        ProcureXPoolFactory(d.poolFactory).transferOwnership(safe);
        ProcureXLaunchpad(d.launchpad).transferOwnership(safe);

        ProcureXPool(d.poolMyrcUsdc).transferOwnership(safe);
        ProcureXPool(d.poolMyrcUsdt).transferOwnership(safe);
        ProcureXPool(d.poolTeizaMyrc).transferOwnership(safe);
        ProcureXPool(d.poolTeizaUsdc).transferOwnership(safe);
        if (d.poolSukukMyrc != address(0)) ProcureXPool(d.poolSukukMyrc).transferOwnership(safe);
        if (d.poolXaumMyrc != address(0)) ProcureXPool(d.poolXaumMyrc).transferOwnership(safe);

        ProcureXVault(d.vaultMyrc).transferOwnership(safe);
        if (d.vaultSukuk != address(0)) ProcureXVault(d.vaultSukuk).transferOwnership(safe);
        if (d.vaultXaum != address(0)) ProcureXVault(d.vaultXaum).transferOwnership(safe);
    }

    function _writeManifest(Config memory c, Deployed memory d) internal {
        string memory part1 = string(
            abi.encodePacked(
                "{\n",
                '  "version": "v2.9-mainnet",\n',
                '  "chainId": ', vm.toString(c.chainId), ",\n",
                '  "rpcUrl": "', c.rpcUrl, '",\n',
                '  "safeMultisig": "', vm.toString(c.safe), '",\n',
                '  "keeperWallet": "', vm.toString(c.keeper), '",\n',
                '  "tokens": {\n',
                '    "MYRC": "', vm.toString(c.myrc), '",\n',
                '    "USDC": "', vm.toString(c.usdc), '",\n',
                '    "USDT": "', vm.toString(c.usdt), '",\n',
                '    "TEIZA": "', vm.toString(c.teiza), '",\n',
                '    "SUKUK": "', vm.toString(c.sukuk), '",\n',
                '    "XAUm": "', vm.toString(c.xaum), '"\n',
                "  },\n"
            )
        );

        string memory part2 = string(
            abi.encodePacked(
                '  "wttt": "', vm.toString(d.wttt), '",\n',
                '  "registry": "', vm.toString(d.registry), '",\n',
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

        vm.writeFile("deployments/teiza-mainnet.json", string(abi.encodePacked(part1, part2)));
    }
}
