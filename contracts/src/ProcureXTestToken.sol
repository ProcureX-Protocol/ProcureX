// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable2Step} from "./SecurityBase.sol";

/// @title ProcureXTestToken
/// @notice Hardened ERC-20 Devnet token with Ownable2Step, role-gated minting, supply cap, and cooldown faucet.
contract ProcureXTestToken is Ownable2Step {
    string public name;
    string public symbol;
    uint8 public immutable decimals;
    uint256 public totalSupply;
    uint256 public immutable maxSupply;
    uint256 public immutable faucetAmount;

    mapping(address => bool) public isMinter;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => uint256) public lastClaimAt;

    uint256 public constant FAUCET_COOLDOWN = 1 hours;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event FaucetClaimed(address indexed user, uint256 amount);
    event MinterUpdated(address indexed account, bool allowed);

    modifier onlyMinter() {
        require(isMinter[msg.sender] || msg.sender == owner, "NOT_MINTER");
        _;
    }

    constructor(
        string memory _name,
        string memory _symbol,
        uint8 _decimals,
        uint256 _faucetAmount
    ) {
        name = _name;
        symbol = _symbol;
        decimals = _decimals;
        faucetAmount = _faucetAmount;
        maxSupply = 1_000_000_000 * (10 ** uint256(_decimals));
        isMinter[msg.sender] = true;
        emit MinterUpdated(msg.sender, true);
    }

    function setMinter(address account, bool allowed) external onlyOwner {
        require(account != address(0), "ZERO_ADDRESS");
        isMinter[account] = allowed;
        emit MinterUpdated(account, allowed);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        return _transfer(msg.sender, to, amount);
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "INSUFFICIENT_ALLOWANCE");
        if (allowed != type(uint256).max) {
            allowance[from][msg.sender] = allowed - amount;
        }
        return _transfer(from, to, amount);
    }

    function faucet() external {
        require(block.timestamp >= lastClaimAt[msg.sender] + FAUCET_COOLDOWN, "COOLDOWN_ACTIVE");
        lastClaimAt[msg.sender] = block.timestamp;
        _mint(msg.sender, faucetAmount);
        emit FaucetClaimed(msg.sender, faucetAmount);
    }

    function mint(address to, uint256 amount) external onlyMinter {
        _mint(to, amount);
    }

    function _mint(address to, uint256 amount) internal {
        require(to != address(0), "ZERO_ADDRESS");
        require(totalSupply + amount <= maxSupply, "MAX_SUPPLY_EXCEEDED");
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function _transfer(address from, address to, uint256 amount) internal returns (bool) {
        require(from != address(0) && to != address(0), "ZERO_ADDRESS");
        require(balanceOf[from] >= amount, "INSUFFICIENT_BALANCE");
        unchecked {
            balanceOf[from] -= amount;
            balanceOf[to] += amount;
        }
        emit Transfer(from, to, amount);
        return true;
    }
}
