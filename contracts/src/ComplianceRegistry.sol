// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable2Step} from "./SecurityBase.sol";

interface IComplianceRegistry {
    function isVerified(address account) external view returns (bool);
}

/// @title ComplianceRegistry
/// @notice Hardened SSDID / ERC-3643 identity verification registry with Ownable2Step.
///         Revoked addresses can NEVER re-verify via selfVerifyDevnet.
contract ComplianceRegistry is Ownable2Step, IComplianceRegistry {
    address public authorizedFaucet;
    bool public devnetSelfVerifyEnabled;

    constructor(bool _devnetSelfVerifyEnabled) {
        devnetSelfVerifyEnabled = _devnetSelfVerifyEnabled;
    }

    mapping(address => bool) public verified;
    mapping(address => bool) public revoked;
    mapping(address => string) public ssdidRef;

    event IdentityUpdated(address indexed account, bool status, string ssdidHash);
    event IdentityRevoked(address indexed account);
    event AuthorizedFaucetUpdated(address indexed faucet);
    event DevnetSelfVerifyToggled(bool enabled);

    function setAuthorizedFaucet(address _faucet) external onlyOwner {
        require(_faucet != address(0), "ZERO_ADDRESS");
        authorizedFaucet = _faucet;
        emit AuthorizedFaucetUpdated(_faucet);
    }

    function setDevnetSelfVerifyEnabled(bool enabled) external onlyOwner {
        devnetSelfVerifyEnabled = enabled;
        emit DevnetSelfVerifyToggled(enabled);
    }

    function setVerified(address account, bool status, string calldata didHash) external onlyOwner {
        require(account != address(0), "ZERO_ADDRESS");
        if (status) {
            revoked[account] = false;
        }
        verified[account] = status;
        ssdidRef[account] = didHash;
        emit IdentityUpdated(account, status, didHash);
    }

    function revoke(address account) external onlyOwner {
        require(account != address(0), "ZERO_ADDRESS");
        verified[account] = false;
        revoked[account] = true;
        emit IdentityRevoked(account);
        emit IdentityUpdated(account, false, "");
    }

    function selfVerifyDevnet(address account) external {
        require(devnetSelfVerifyEnabled, "SELF_VERIFY_DISABLED");
        require(account != address(0), "ZERO_ADDRESS");
        require(!revoked[account], "ACCOUNT_REVOKED");
        require(msg.sender == account || msg.sender == authorizedFaucet, "UNAUTHORIZED_CALLER");
        verified[account] = true;
        ssdidRef[account] = "did:teiza:devnet-verified";
        emit IdentityUpdated(account, true, "did:teiza:devnet-verified");
    }

    function batchVerify(address[] calldata accounts, bool status) external onlyOwner {
        for (uint256 i = 0; i < accounts.length; i++) {
            require(accounts[i] != address(0), "ZERO_ADDRESS");
            if (status) revoked[accounts[i]] = false;
            verified[accounts[i]] = status;
            emit IdentityUpdated(accounts[i], status, "");
        }
    }

    function isVerified(address account) external view override returns (bool) {
        return verified[account] && !revoked[account];
    }
}
