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

interface Vm {
    function envUint(string calldata key) external returns (uint256);
    function addr(uint256 privateKey) external pure returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
    function toString(address value) external pure returns (string memory);
    function writeFile(string calldata path, string calldata data) external;
}

contract DeployTeiza {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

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

        vm.startBroadcast(deployerKey);

        Deployed memory d;

        // 1. Canonical WTTT + Hardened Test Tokens
        d.wttt = address(new WTTT());
        ProcureXTestToken myrcT = new ProcureXTestToken("Malaysian Ringgit Coin", "MYRC", 18, 25_000 ether);
        ProcureXTestToken usdcT = new ProcureXTestToken("USD Coin", "USDC", 6, 10_000 * 1e6);
        ProcureXTestToken usdtT = new ProcureXTestToken("Tether USD", "USDT", 6, 10_000 * 1e6);
        ProcureXTestToken teizaT = new ProcureXTestToken("TEIZA Network Token", "TEIZA", 18, 5_000 ether);
        ProcureXTestToken sukukT = new ProcureXTestToken("Tokenized Wakalah Sukuk", "SUKUK", 18, 50 ether);
        ProcureXTestToken xaumT = new ProcureXTestToken("Allocated Gold Token", "XAUm", 18, 2 ether);

        d.myrc = address(myrcT);
        d.usdc = address(usdcT);
        d.usdt = address(usdtT);
        d.teiza = address(teizaT);
        d.sukuk = address(sukukT);
        d.xaum = address(xaumT);

        // 2. Treasury & Weekly No-Loss Prize Splitter (60% Treasury / 40% Prize Pool)
        ProcureXTreasuryAndPrize tp = new ProcureXTreasuryAndPrize(deployer, 6_000);
        d.treasuryPrize = address(tp);

        // 3. ComplianceRegistry, Faucet, Pioneer & Frontier Router V2
        ComplianceRegistry reg = new ComplianceRegistry(true);
        reg.setVerified(deployer, true, "did:teiza:deployer");
        d.registry = address(reg);

        ProcureXFaucet faucet = new ProcureXFaucet(
            d.myrc, d.usdc, d.usdt, d.teiza, d.sukuk, d.xaum, d.registry
        );
        d.faucet = address(faucet);
        reg.setAuthorizedFaucet(d.faucet);

        myrcT.setMinter(d.faucet, true);
        usdcT.setMinter(d.faucet, true);
        usdtT.setMinter(d.faucet, true);
        teizaT.setMinter(d.faucet, true);
        sukukT.setMinter(d.faucet, true);
        xaumT.setMinter(d.faucet, true);

        ProcureXPioneer pioneer = new ProcureXPioneer();
        d.pioneer = address(pioneer);

        ProcureXRouter router = new ProcureXRouter();
        d.router = address(router);
        router.setPioneer(d.pioneer);
        pioneer.setAuthorizedRouter(d.router);

        // 4. Dual-Curve, Dual-Mode Liquidity Pools V2
        // StableSwap FX pools (A = 50, 5 bps fee, 20% protocol cut)
        ProcureXPool pMyrcUsdc = new ProcureXPool(
            d.myrc, d.usdc, 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        ProcureXPool pMyrcUsdt = new ProcureXPool(
            d.myrc, d.usdt, 5, false, address(0), true, 50, MYRC_SCALE, USD6_SCALE
        );
        // Constant-product core & ERC-3643 pools
        ProcureXPool pTeizaMyrc = new ProcureXPool(
            d.teiza, d.myrc, 30, false, address(0), false, 0, 0, 0
        );
        ProcureXPool pTeizaUsdc = new ProcureXPool(
            d.teiza, d.usdc, 30, false, address(0), false, 0, 0, 0
        );
        ProcureXPool pSukukMyrc = new ProcureXPool(
            d.sukuk, d.myrc, 10, true, d.registry, false, 0, 0, 0
        );
        ProcureXPool pXaumMyrc = new ProcureXPool(
            d.xaum, d.myrc, 15, true, d.registry, false, 0, 0, 0
        );

        d.poolMyrcUsdc = address(pMyrcUsdc);
        d.poolMyrcUsdt = address(pMyrcUsdt);
        d.poolTeizaMyrc = address(pTeizaMyrc);
        d.poolTeizaUsdc = address(pTeizaUsdc);
        d.poolSukukMyrc = address(pSukukMyrc);
        d.poolXaumMyrc = address(pXaumMyrc);

        _bindPool(pMyrcUsdc, router, d.treasuryPrize);
        _bindPool(pMyrcUsdt, router, d.treasuryPrize);
        _bindPool(pTeizaMyrc, router, d.treasuryPrize);
        _bindPool(pTeizaUsdc, router, d.treasuryPrize);
        _bindPool(pSukukMyrc, router, d.treasuryPrize);
        _bindPool(pXaumMyrc, router, d.treasuryPrize);

        // 5. Shariah-Aligned No-Loss Prize Vaults
        d.vaultMyrc = address(new ProcureXVault("MYRC Sovereign Vault", "pxMYRC", d.myrc, 20_000));
        d.vaultSukuk = address(new ProcureXVault("Tokenized Sukuk Vault", "pxSUKUK", d.sukuk, 25_000));
        d.vaultXaum = address(new ProcureXVault("XAUm Gold Yield Vault", "pxXAUm", d.xaum, 15_000));

        // 6. Mint & Seed Initial Liquidity
        myrcT.mint(deployer, 5_000_000 ether);
        usdcT.mint(deployer, 1_000_000 * 1e6);
        usdtT.mint(deployer, 1_000_000 * 1e6);
        teizaT.mint(deployer, 1_000_000 ether);
        sukukT.mint(deployer, 2_000 ether);
        xaumT.mint(deployer, 100 ether);

        uint256 deadline = block.timestamp + 30 minutes;
        _seedPool(myrcT, usdcT, pMyrcUsdc, 444_050 ether, 100_000 * 1e6, deployer, deadline);
        _seedPool(myrcT, usdtT, pMyrcUsdt, 444_050 ether, 100_000 * 1e6, deployer, deadline);
        _seedPool(teizaT, myrcT, pTeizaMyrc, 100_000 ether, 186_500 ether, deployer, deadline);
        _seedPool(teizaT, usdcT, pTeizaUsdc, 100_000 ether, 42_000 * 1e6, deployer, deadline);
        _seedPool(sukukT, myrcT, pSukukMyrc, 500 ether, 227_350 ether, deployer, deadline);
        _seedPool(xaumT, myrcT, pXaumMyrc, 20 ether, 234_460 ether, deployer, deadline);

        vm.stopBroadcast();

        _writeManifest(d);
    }

    function _bindPool(ProcureXPool pool, ProcureXRouter router, address feeRecipient) internal {
        pool.setRouter(address(router));
        pool.setFeeRecipient(feeRecipient);
        router.registerPool(address(pool));
    }

    function _seedPool(
        ProcureXTestToken tokenA,
        ProcureXTestToken tokenB,
        ProcureXPool pool,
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
        string memory json = string(
            abi.encodePacked(
                "{\n",
                '  "version": "v2",\n',
                '  "chainId": 36854461,\n',
                '  "rpcUrl": "https://rpc.devnet.teiza.com",\n',
                '  "tokens": {\n',
                '    "MYRC": "', vm.toString(d.myrc), '",\n',
                '    "USDC": "', vm.toString(d.usdc), '",\n',
                '    "USDT": "', vm.toString(d.usdt), '",\n',
                '    "TEIZA": "', vm.toString(d.teiza), '",\n',
                '    "SUKUK": "', vm.toString(d.sukuk), '",\n',
                '    "XAUm": "', vm.toString(d.xaum), '"\n',
                "  },\n",
                '  "wttt": "', vm.toString(d.wttt), '",\n',
                '  "registry": "', vm.toString(d.registry), '",\n',
                '  "faucet": "', vm.toString(d.faucet), '",\n',
                '  "pioneer": "', vm.toString(d.pioneer), '",\n',
                '  "router": "', vm.toString(d.router), '",\n',
                '  "treasuryPrize": "', vm.toString(d.treasuryPrize), '",\n',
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
        vm.writeFile("deployments/teiza-devnet.json", json);
    }
}
