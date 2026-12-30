// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SwiezBuyback} from "../src/SwiezBuyback.sol";
import {SwiezLaunchpad} from "../src/SwiezLaunchpad.sol";
import {SwiezPioneer} from "../src/SwiezPioneer.sol";
import {SwiezPool} from "../src/SwiezPool.sol";
import {SwiezRouter} from "../src/SwiezRouter.sol";
import {SwiezTestToken} from "../src/SwiezTestToken.sol";
import {WTTT} from "../src/WTTT.sol";

interface IERC20Approve {
    function approve(address spender, uint256 amount) external returns (bool);
}

interface Vm {
    function envUint(string calldata key) external returns (uint256);
    function addr(uint256 privateKey) external pure returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
    function toString(address value) external pure returns (string memory);
    function writeFile(string calldata path, string calldata data) external;
}

/// @title UpgradeToWTTT
/// @notice Surgical Devnet upgrade deploying WTTT/MYRC and WTTT/USDC pools and rewiring
///         SwiezBuyback, SwiezPioneer, and SwiezLaunchpad from mock TEIZA ERC-20 to canonical WTTT.
contract UpgradeToWTTT {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address constant MYRC = 0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e;
    address constant USDC = 0x7aeA1196116718Eb1b9dB91CeFBE952E13575c78;
    address constant OLD_TEIZA = 0x7Bd811f905f9F366c2fc07253f5914539975118f;
    address constant WTTT_ADDR = 0x96531caC800b0Cd3281812e370024dc4eF44DB08;
    address constant PIONEER = 0x8F90654015C399EE541e95A695243f833E8DB955;
    address constant ROUTER = 0x8B526AA533e77658b3A57c2bE1F2501cd58373fa;
    address constant TREASURY_PRIZE = 0x95dA7E8F38D1b096F3251A57b2955be13cf9e5d5;
    address constant BUYBACK = 0x3D1058e3A8A909B1c349740fe7943CC0c2985B51;
    address constant LAUNCHPAD = 0xeC6f78Ca88629dAE99e9Ad4d7c3893905ec87be1;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);

        SwiezRouter router = SwiezRouter(ROUTER);

        // 1. Deploy 2 new permissionless 30 bps V2.10 WTTT pools
        SwiezPool poolTttMyrc = new SwiezPool(
            WTTT_ADDR, MYRC, 30, false, address(0), false, 0, 0, 0
        );
        SwiezPool poolTttUsdc = new SwiezPool(
            WTTT_ADDR, USDC, 30, false, address(0), false, 0, 0, 0
        );

        poolTttMyrc.setRouter(ROUTER);
        poolTttMyrc.setFeeRecipient(TREASURY_PRIZE);
        router.registerPool(address(poolTttMyrc));

        poolTttUsdc.setRouter(ROUTER);
        poolTttUsdc.setFeeRecipient(TREASURY_PRIZE);
        router.registerPool(address(poolTttUsdc));

        // 2. Wrap 6.0 native TTT -> WTTT (leaves ~1.98 TTT for gas) and mint 100 Devnet USDC
        WTTT wttt = WTTT(payable(WTTT_ADDR));
        wttt.deposit{value: 6 ether}();
        SwiezTestToken(USDC).mint(deployer, 100 * 1e6);

        // 3. Seed both pools at exact parity: 1 TTT = 100 MYRC = $22.52 USDC
        uint256 deadline = block.timestamp + 30 minutes;

        wttt.approve(address(poolTttMyrc), 3.5 ether);
        IERC20Approve(MYRC).approve(address(poolTttMyrc), 350 ether);
        poolTttMyrc.addLiquidity(3.5 ether, 350 ether, 3.5 ether, 350 ether, deployer, deadline);

        wttt.approve(address(poolTttUsdc), 2.5 ether);
        IERC20Approve(USDC).approve(address(poolTttUsdc), 56_300_000);
        poolTttUsdc.addLiquidity(2.5 ether, 56_300_000, 2.5 ether, 56_300_000, deployer, deadline);

        // 4. Rewire Buyback to burn WTTT permanently to 0xdead
        SwiezBuyback(BUYBACK).setConfig(WTTT_ADDR, 1 hours, 10_000 ether);

        // 5. Rewire Pioneer points: enable WTTT (min 0.05 TTT, 1 PTS / 0.01 TTT), disable mock TEIZA
        SwiezPioneer pioneer = SwiezPioneer(PIONEER);
        pioneer.configurePointToken(WTTT_ADDR, 0.05 ether, 0.01 ether);
        pioneer.configurePointToken(OLD_TEIZA, 0, 0);

        // 6. Rewire Launchpad quotes: disable mock TEIZA, enable WTTT as "TTT"
        SwiezLaunchpad lp = SwiezLaunchpad(LAUNCHPAD);
        lp.setQuoteEnabled(OLD_TEIZA, false);
        lp.configureQuoteAsset(
            WTTT_ADDR,
            true,
            false,
            18,
            "TTT",
            1.5 ether,
            5 ether,
            0.5 ether,
            0.5 ether,
            0.05 ether,
            0.5 ether
        );

        vm.stopBroadcast();

        string memory out = string(
            abi.encodePacked(
                "{\n",
                '  "wttt": "', vm.toString(WTTT_ADDR), '",\n',
                '  "poolTttMyrc": "', vm.toString(address(poolTttMyrc)), '",\n',
                '  "poolTttUsdc": "', vm.toString(address(poolTttUsdc)), '"\n',
                "}\n"
            )
        );
        vm.writeFile("deployments/wttt-upgrade.json", out);
    }
}
