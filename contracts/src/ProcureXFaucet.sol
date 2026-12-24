// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "./SecurityBase.sol";

interface IMintableToken {
    function mint(address to, uint256 amount) external;
    function faucetAmount() external view returns (uint256);
}

interface IRegistryVerify {
    function selfVerifyDevnet(address account) external;
}

/// @title ProcureXFaucet
/// @notice Hardened single-tx Devnet onboarding faucet with ReentrancyGuard and zero-address checks.
contract ProcureXFaucet is ReentrancyGuard {
    IMintableToken public immutable myrc;
    IMintableToken public immutable usdc;
    IMintableToken public immutable usdt;
    IMintableToken public immutable teiza;
    IMintableToken public immutable sukuk;
    IMintableToken public immutable xaum;
    IRegistryVerify public immutable registry;

    uint256 public constant COOLDOWN = 1 hours;
    mapping(address => uint256) public lastClaimAt;

    event TestPackClaimed(address indexed user, uint256 timestamp);

    constructor(
        address _myrc,
        address _usdc,
        address _usdt,
        address _teiza,
        address _sukuk,
        address _xaum,
        address _registry
    ) {
        require(
            _usdc != address(0) &&
                _usdt != address(0) &&
                _teiza != address(0) &&
                _sukuk != address(0) &&
                _xaum != address(0),
            "ZERO_TOKEN"
        );
        myrc = IMintableToken(_myrc);
        usdc = IMintableToken(_usdc);
        usdt = IMintableToken(_usdt);
        teiza = IMintableToken(_teiza);
        sukuk = IMintableToken(_sukuk);
        xaum = IMintableToken(_xaum);
        registry = IRegistryVerify(_registry);
    }

    function claimAll() external nonReentrant {
        require(block.timestamp >= lastClaimAt[msg.sender] + COOLDOWN, "COOLDOWN_ACTIVE");
        lastClaimAt[msg.sender] = block.timestamp;

        if (address(myrc) != address(0)) {
            myrc.mint(msg.sender, myrc.faucetAmount());
        }
        usdc.mint(msg.sender, usdc.faucetAmount());
        usdt.mint(msg.sender, usdt.faucetAmount());
        teiza.mint(msg.sender, teiza.faucetAmount());
        sukuk.mint(msg.sender, sukuk.faucetAmount());
        xaum.mint(msg.sender, xaum.faucetAmount());

        if (address(registry) != address(0)) {
            registry.selfVerifyDevnet(msg.sender);
        }

        emit TestPackClaimed(msg.sender, block.timestamp);
    }
}
