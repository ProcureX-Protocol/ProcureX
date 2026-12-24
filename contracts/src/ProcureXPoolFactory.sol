// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ProcureXGraduatedPool} from "./ProcureXGraduatedPool.sol";
import {Ownable2Step} from "./SecurityBase.sol";

/// @title ProcureXPoolFactory
/// @notice EIP-170-friendly factory deploying Pons-style quote-only MYRC fee pools for ProcureXLaunchpad V2/V3.
contract ProcureXPoolFactory is Ownable2Step {
    address public launchpad;

    event LaunchpadUpdated(address indexed launchpad);
    event PoolCreated(
        address indexed pool,
        address indexed token,
        address indexed myrc,
        address creatorFeeRecipient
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

    function createGraduatedPool(
        address token,
        address myrc,
        address creatorFeeRecipient,
        address treasuryPrize
    ) external onlyLaunchpad returns (address poolAddr) {
        ProcureXGraduatedPool pool = new ProcureXGraduatedPool(
            token,
            myrc,
            creatorFeeRecipient,
            treasuryPrize,
            msg.sender,
            owner
        );
        poolAddr = address(pool);
        emit PoolCreated(poolAddr, token, myrc, creatorFeeRecipient);
    }
}
