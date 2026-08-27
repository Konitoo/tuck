// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The slice of the Pons v2 launchpad the vault talks to.
///
/// @dev UNVERIFIED AGAINST MAINNET. Per the Pons v2 docs, creator fees and the
///      creator tax accrue as a claimable balance denominated in the launch's
///      quote asset, and the creator can repoint the fee recipient with
///      `transferCreatorFeeRecipient(token, newRecipient)`. The exact function
///      names, argument order and return values below are our best reading of
///      those docs and MUST be checked against the deployed Pons contract
///      before mainnet — a wrong selector makes `raid()` revert.
///
///      This is not a safety risk: `raid()` is a convenience path only. If the
///      selector is wrong (or Pons refuses to pay a contract recipient), the
///      fallback is to claim to an EOA and transfer the quote asset into the
///      vault by hand. The vault values its treasury purely by
///      `loot.balanceOf(address(this))`, so both paths are equivalent.
interface IPons {
    /// @notice Pull the caller's accrued creator fees for `token`.
    /// @return amount Quote-asset amount transferred to the caller.
    function claimCreatorFees(address token) external returns (uint256 amount);

    /// @notice Creator fees accrued and not yet claimed by `recipient`.
    function claimableCreatorFees(address token, address recipient)
        external
        view
        returns (uint256);
}
