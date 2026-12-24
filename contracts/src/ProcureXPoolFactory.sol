// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {LaunchToken} from "./LaunchToken.sol";
import {ProcureXGraduatedPool} from "./ProcureXGraduatedPool.sol";
import {Ownable2Step} from "./SecurityBase.sol";

/// @title ProcureXPoolFactory (V2.8 Multi-Quote)
/// @notice EIP-170-friendly factory deploying quote-only fee pools for ProcureXLaunchpad V2.8.
contract ProcureXPoolFactory is Ownable2Step {
    address public launchpad;

    event LaunchpadUpdated(address indexed launchpad);
    event PoolCreated(
        address indexed pool,
        address indexed token,
        address indexed quoteToken,
        address creatorFeeRecipient,
        bool complianceGated
    );

    modifier onlyLaunchpad() {
        require(msg.sender == launchpad || msg.sender == owner, "ONLY_LAUNCHPAD");
        _;
    }

    function setLaunchpad(address _launchpad) external onlyOwner {
        require(_launchpad != address(0), "ZERO_ADDRESS");
        launchpad = _launchpad;
        emit LaunchpadUpdated(_launchpad);
    }

    function createLaunchToken(
        string calldata name_,
        string calldata symbol_,
        uint256 totalSupply_,
        address mintTo
    ) external onlyLaunchpad returns (address tokenAddr) {
        tokenAddr = address(new LaunchToken(name_, symbol_, totalSupply_, mintTo));
    }

    function createGraduatedPool(
        address token,
        address quoteToken,
        address creatorFeeRecipient,
        address treasuryPrize,
        address complianceRegistry,
        bool complianceGated
    ) external onlyLaunchpad returns (address poolAddr) {
        ProcureXGraduatedPool pool = new ProcureXGraduatedPool(
            token,
            quoteToken,
            creatorFeeRecipient,
            treasuryPrize,
            msg.sender,
            owner,
            complianceRegistry,
            complianceGated
        );
        poolAddr = address(pool);
        emit PoolCreated(poolAddr, token, quoteToken, creatorFeeRecipient, complianceGated);
    }
}
