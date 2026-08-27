// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPons} from "../IPons.sol";
import {TuckVault} from "../TuckVault.sol";

/// @dev Stand-in for the Pons-launched TUCK and for the tokenized stock.
contract MockERC20 is ERC20 {
    constructor(string memory n, string memory s, uint256 supply) ERC20(n, s) {
        _mint(msg.sender, supply);
    }
}

/// @dev Stand-in for the Pons launchpad: accrues creator fees in the quote
///      asset and pays them out on a pull, the way the v2 docs describe.
contract MockPons is IPons {
    IERC20 public immutable quote;
    mapping(address => mapping(address => uint256)) public accrued; // token => recipient => amount

    constructor(IERC20 _quote) {
        quote = _quote;
    }

    /// @dev Simulates trading fees piling up for `recipient`.
    function accrueFor(address token, address recipient, uint256 amount) external {
        accrued[token][recipient] += amount;
        quote.transferFrom(msg.sender, address(this), amount);
    }

    function claimCreatorFees(address token) external override returns (uint256 amount) {
        amount = accrued[token][msg.sender];
        accrued[token][msg.sender] = 0;
        if (amount > 0) quote.transfer(msg.sender, amount);
    }

    function claimableCreatorFees(address token, address recipient)
        external
        view
        override
        returns (uint256)
    {
        return accrued[token][recipient];
    }
}

/// @dev A Pons that reports a bigger haul than it actually pays, to prove the
///      vault trusts its own balance delta and not the return value.
contract LyingPons is IPons {
    IERC20 public immutable quote;
    uint256 public payout;

    constructor(IERC20 _quote) {
        quote = _quote;
    }

    function setPayout(uint256 p) external {
        payout = p;
    }

    function claimCreatorFees(address) external override returns (uint256) {
        quote.transfer(msg.sender, payout);
        return payout * 1000; // wildly overstated
    }

    function claimableCreatorFees(address, address) external pure override returns (uint256) {
        return 0;
    }
}

/// @dev Tries to re-enter the vault from inside a token transfer.
contract ReentrantLoot is ERC20 {
    TuckVault public vault;
    bool public armed;

    constructor(uint256 supply) ERC20("Reentrant Loot", "RLOOT") {
        _mint(msg.sender, supply);
    }

    function arm(TuckVault v) external {
        vault = v;
        armed = true;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (armed && address(vault) != address(0) && to != address(0) && from == address(vault)) {
            armed = false;
            vault.splitLoot(1); // must revert the whole call
        }
    }
}
