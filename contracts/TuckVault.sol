// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPons} from "./IPons.sol";

/// @title TuckVault — Friar Tuck's strongbox
///
/// @notice A treasury for a Pons-launched memecoin ($TUCK) whose 2% creator tax
///         is paid in the launch's quote asset — a tokenized stock (the "loot").
///         The vault collects that loot and hands it back to holders pro rata.
///
///         Two ways loot arrives, and the vault does not care which:
///           1. `raid()` — pulls the creator-fee balance out of Pons into the
///              vault. Whoever pays the gas keeps a scout's share, sized by how
///              long they have held (see "The Roster" below).
///           2. A plain ERC20 transfer of loot to this address. The treasury is
///              valued as `loot.balanceOf(address(this))`, so a hand-delivered
///              claim counts exactly the same.
///         Path 2 means the vault has no hard dependency on the Pons interface:
///         if `raid()` ever breaks, nothing about holder claims changes.
///
///         Every haul splits two ways. A fifth becomes **wages**: loot the
///         roster can draw with `claimWages()` while keeping every token they
///         hold. The other four fifths stay in the **strongbox** as permanent
///         backing, which only leaves when a holder gives up their position.
///         Wages are the reason to hold; the strongbox is the reason to stay.
///
///         `splitLoot()` locks the caller's TUCK in here forever (out of
///         circulation) and pays out their share of the strongbox. Leave before
///         UNLOCK_TS and the Sheriff keeps 10%, which stays in the vault for
///         the Merry Men who wait. This needs no roster and no minimum: a claim
///         on the strongbox is property, and every holder has one.
///
///         --- The Roster -------------------------------------------------
///         The scout's share is not a race. A raid opens once a day, and the
///         right to lead it is earned by holding:
///
///           hour 0-8   of the window: veterans only   (>= 30 days mustered)
///           hour 8-16  of the window: merry men       (>=  7 days mustered)
///           hour 16-24 of the window: anyone at all   (so it never stalls)
///
///         `muster()` puts you on the roster and starts your clock. Sell below
///         the balance you mustered with and your standing is gone until you
///         muster again — which restarts the clock at zero. Splitting a stack
///         across ten wallets does not multiply anything: each wallet must meet
///         the muster minimum on its own and serve its own time, and only one
///         raid per day pays out to anyone.
///
///         There is deliberately no randomness here. A "your claim succeeds
///         with probability p" lottery is not a lottery on-chain: a bot can
///         simulate the call, see whether it wins, and only pay gas when it
///         does. Every source of on-chain entropy is either predictable or
///         manipulable by whoever builds the block. Time served is the one
///         thing a bot cannot fake.
///         ------------------------------------------------------------------
///
///         No owner. No mint. No pause. No rescue function. Nothing here can be
///         withdrawn except by a holder locking TUCK for their own share, or as
///         a scout's share on a raid the vault itself just collected.
contract TuckVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice The Pons-launched memecoin.
    IERC20 public immutable tuck;
    /// @notice The tokenized stock the tax is denominated in (quote asset).
    IERC20 public immutable loot;
    /// @notice The Pons launchpad. May be address(0) to disable `raid()` entirely.
    IPons public immutable pons;
    /// @notice Fallback route for the tax, used only if Pons refuses to pay a
    ///         contract and the creator fees must land in a wallet first.
    ///
    ///         That wallet approves this vault once, and from then on anybody
    ///         can call `sweep()` to drag the loot in. The address is fixed at
    ///         deploy and can never be changed, so the only discretion left to
    ///         the creator is revoking the approval — which is a public on-chain
    ///         event anyone can watch for. Trust shrinks from "he remembers to
    ///         forward it" down to "one visible permission is still in place".
    ///
    ///         address(0) disables `sweep()` entirely, which is what you want
    ///         when Pons pays this contract directly.
    address public immutable collector;
    /// @notice Minimum TUCK balance to join the roster. Set at deploy.
    uint256 public immutable musterMinimum;

    /// @dev 2066-01-01 00:00:00 UTC — a thousand years after Hastings.
    uint256 public constant UNLOCK_TS = 3_029_529_600;
    /// @dev Withheld from early leavers and left to the remaining holders. 10%.
    uint256 public constant SHERIFF_CUT_BPS = 1_000;
    uint256 public constant BPS = 10_000;

    /// @dev Share of every haul paid out to the roster as claimable wages. 20%.
    ///      The other 80% stays in the strongbox as permanent backing.
    uint256 public constant WAGE_BPS = 2_000;
    /// @dev Fixed-point scale for the wage accumulator.
    uint256 private constant ACC = 1e27;

    /// @dev One raid per day.
    uint256 public constant RAID_COOLDOWN = 1 days;
    /// @dev Time served before a holder counts as a merry man, then a veteran.
    uint256 public constant MERRY_MAN_SERVICE = 7 days;
    uint256 public constant VETERAN_SERVICE = 30 days;
    /// @dev Priority windows, measured from the moment the raid opens.
    uint256 public constant VETERAN_WINDOW = 8 hours;
    uint256 public constant MERRY_MAN_WINDOW = 16 hours;

    /// @dev Scout's share of the haul, by standing.
    uint256 public constant SCOUT_BPS_STRANGER = 10; // 0.10%
    uint256 public constant SCOUT_BPS_MERRY_MAN = 25; // 0.25%
    uint256 public constant SCOUT_BPS_VETERAN = 50; // 0.50%

    struct Muster {
        uint64 since; // when this wallet joined the roster
        uint192 balance; // the balance it swore to keep
    }

    /// @notice The roster.
    mapping(address => Muster) public roster;

    /// --- wages ---------------------------------------------------------
    /// @notice Loot earmarked for the roster. Not part of the strongbox.
    uint256 public wagePool;
    /// @notice Cumulative loot per unit of mustered weight, scaled by ACC.
    uint256 public accWagePerWeight;
    /// @notice Sum of every active roster member's mustered balance.
    uint256 public totalWeight;
    /// @notice Each member's registered weight (their mustered balance).
    mapping(address => uint256) public weightOf;
    /// @dev Accumulator value at each member's last settlement.
    mapping(address => uint256) private wageDebt;
    /// @notice Wages settled and waiting to be withdrawn.
    mapping(address => uint256) public unclaimedWages;

    /// @notice Timestamp of the last successful raid.
    uint256 public lastRaid;
    /// @notice TUCK locked here by `splitLoot()`, cumulative. Never leaves.
    uint256 public totalLocked;
    /// @notice Loot handed out to holders, cumulative. For the front end.
    uint256 public totalPaidOut;
    /// @notice Loot forfeited by early leavers, cumulative. For the front end.
    uint256 public totalSheriffCut;

    enum Standing {
        Stranger,
        MerryMan,
        Veteran
    }

    event Mustered(address indexed merryMan, uint256 balance);
    event Raid(address indexed scout, uint256 hauled, uint256 scoutShare, Standing standing);
    event Deposited(address indexed from, uint256 amount);
    event WagesPaid(address indexed merryMan, uint256 amount);
    event Deserted(address indexed merryMan, uint256 forfeited);
    event LootSplit(
        address indexed merryMan,
        uint256 tuckLocked,
        uint256 lootOut,
        uint256 sheriffCut
    );

    error NothingHauled();
    error RaidTooSoon();
    error NoPons();
    error NothingToSplit();
    error EmptyStrongbox();
    error BelowMusterMinimum();
    error NotYourWindow();
    error NoWagesDue();
    error StillLoyal();
    error NoCollector();

    constructor(
        IERC20 _tuck,
        IERC20 _loot,
        IPons _pons,
        address _collector,
        uint256 _musterMinimum
    ) {
        tuck = _tuck;
        loot = _loot;
        pons = _pons;
        collector = _collector;
        musterMinimum = _musterMinimum;
    }

    // ------------------------------------------------------------------
    // The roster
    // ------------------------------------------------------------------

    /// @notice Join the roster and start your clock, at your current balance.
    ///         Being on the roster is what earns wages and the right to lead a
    ///         raid; it does not affect your claim on the strongbox, which
    ///         every holder has regardless.
    /// @dev Re-mustering always restarts the clock, so there is no way to
    ///      "top up" seniority — you either hold what you swore to, or you
    ///      start again. Wages accrued so far are settled first and kept.
    function muster() external {
        _settle(msg.sender);

        uint256 bal = tuck.balanceOf(msg.sender);
        if (bal < musterMinimum) revert BelowMusterMinimum();

        totalWeight = totalWeight - weightOf[msg.sender] + bal;
        weightOf[msg.sender] = bal;
        wageDebt[msg.sender] = accWagePerWeight;
        roster[msg.sender] = Muster({since: uint64(block.timestamp), balance: uint192(bal)});

        emit Mustered(msg.sender, bal);
    }

    /// @notice Draw the wages you have earned since your last settlement.
    ///         Holding is enough — nothing is burned, your position is untouched.
    function claimWages() external nonReentrant returns (uint256 amount) {
        _settle(msg.sender);
        amount = unclaimedWages[msg.sender];
        if (amount == 0) revert NoWagesDue();

        unclaimedWages[msg.sender] = 0;
        wagePool -= amount;
        loot.safeTransfer(msg.sender, amount);

        emit WagesPaid(msg.sender, amount);
    }

    /// @notice Strike a deserter off the roster. Permissionless: anyone may
    ///         call it, and every remaining member's share of future wages
    ///         grows when they do.
    function discharge(address who) external {
        if (weightOf[who] == 0 || serviceOf(who) != 0) revert StillLoyal();
        _settle(who);
    }

    /// @dev Books whatever `who` has earned since their last settlement.
    ///      A member who has sold below the balance they mustered with forfeits
    ///      that accrual and leaves the roster — the forfeited loot stops being
    ///      earmarked as wages and so becomes part of the strongbox, exactly
    ///      like the Sheriff's cut. Deserters feed the camp.
    function _settle(address who) internal {
        uint256 w = weightOf[who];
        if (w == 0) {
            wageDebt[who] = accWagePerWeight;
            return;
        }

        uint256 owed = (w * (accWagePerWeight - wageDebt[who])) / ACC;
        wageDebt[who] = accWagePerWeight;

        if (tuck.balanceOf(who) >= roster[who].balance) {
            if (owed > 0) unclaimedWages[who] += owed;
            return;
        }

        // Deserted.
        if (owed > wagePool) owed = wagePool; // defensive against rounding
        wagePool -= owed;
        totalWeight -= w;
        weightOf[who] = 0;
        delete roster[who];
        emit Deserted(who, owed);
    }

    /// @notice How long `who` has served, in seconds. Zero if they never
    ///         mustered, or if they have sold below the balance they mustered
    ///         with — the roster is checked against the live balance, so
    ///         standing decays the moment the tokens move.
    function serviceOf(address who) public view returns (uint256) {
        Muster memory m = roster[who];
        if (m.since == 0) return 0;
        if (tuck.balanceOf(who) < m.balance) return 0;
        return block.timestamp - m.since;
    }

    /// @notice `who`'s standing on the roster right now.
    function standingOf(address who) public view returns (Standing) {
        uint256 served = serviceOf(who);
        if (served >= VETERAN_SERVICE) return Standing.Veteran;
        if (served >= MERRY_MAN_SERVICE) return Standing.MerryMan;
        return Standing.Stranger;
    }

    // ------------------------------------------------------------------
    // Filling the strongbox
    // ------------------------------------------------------------------

    /// @notice Haul this token's accrued creator fees out of Pons and into the
    ///         vault, and keep a scout's share sized by your standing.
    /// @dev Measures the balance delta rather than trusting the return value,
    ///      so a Pons implementation that reports optimistically cannot inflate
    ///      the scout's share.
    function raid() external nonReentrant returns (uint256 hauled) {
        if (address(pons) == address(0)) revert NoPons();
        Standing standing = _openWindow();

        uint256 before = loot.balanceOf(address(this));
        pons.claimCreatorFees(address(tuck));
        hauled = loot.balanceOf(address(this)) - before;

        _bank(hauled, standing);
    }

    /// @notice Drag the tax in from the collector wallet instead of from Pons.
    ///         Same daily window, same seniority rules, same scout's share —
    ///         only the source differs. Anyone may call it; the collector never
    ///         has to be online, and cannot choose where the loot goes.
    /// @dev Takes whatever the collector has actually approved and actually
    ///      holds, whichever is smaller, so a partial approval still works.
    function sweep() external nonReentrant returns (uint256 hauled) {
        if (collector == address(0)) revert NoCollector();
        Standing standing = _openWindow();

        uint256 held = loot.balanceOf(collector);
        uint256 allowed = loot.allowance(collector, address(this));
        uint256 take = held < allowed ? held : allowed;
        if (take == 0) revert NothingHauled();

        uint256 before = loot.balanceOf(address(this));
        loot.safeTransferFrom(collector, address(this), take);
        hauled = loot.balanceOf(address(this)) - before;

        _bank(hauled, standing);
    }

    /// @dev Enforces one haul a day and the seniority windows, then stamps the
    ///      clock. Shared by `raid()` and `sweep()` so neither can be used to
    ///      dodge the other's cooldown.
    function _openWindow() internal returns (Standing standing) {
        uint256 opensAt = lastRaid + RAID_COOLDOWN;
        if (block.timestamp < opensAt) revert RaidTooSoon();

        standing = standingOf(msg.sender);
        uint256 intoWindow = block.timestamp - opensAt;
        if (intoWindow < VETERAN_WINDOW) {
            if (standing != Standing.Veteran) revert NotYourWindow();
        } else if (intoWindow < MERRY_MAN_WINDOW) {
            if (standing == Standing.Stranger) revert NotYourWindow();
        }
        // After MERRY_MAN_WINDOW the haul is open to anyone, so a quiet roster
        // can never leave the fees stranded.

        lastRaid = block.timestamp;
    }

    /// @notice Push loot into the vault and have it split properly.
    ///
    ///         This is the function a forwarder should call. A plain ERC20
    ///         transfer to this address also works, but it lands entirely in
    ///         the strongbox and the roster never sees a penny of it — so a bot
    ///         that only transfers would quietly starve the wage pool forever.
    ///
    ///         Permissionless, no cooldown, no reward: whoever calls it is
    ///         giving the vault money, so there is nothing to rate-limit and
    ///         nothing to pay them for.
    /// @dev Requires an ERC20 approval of `amount` loot to this contract.
    function deposit(uint256 amount) external nonReentrant returns (uint256 received) {
        if (amount == 0) revert NothingToSplit();

        uint256 before = loot.balanceOf(address(this));
        loot.safeTransferFrom(msg.sender, address(this), amount);
        received = loot.balanceOf(address(this)) - before;

        _split(received);
        emit Deposited(msg.sender, received);
    }

    /// @dev Pays the scout, then splits the rest into wages and backing.
    function _bank(uint256 hauled, Standing standing) internal {
        if (hauled == 0) revert NothingHauled();

        uint256 shareBps = standing == Standing.Veteran
            ? SCOUT_BPS_VETERAN
            : standing == Standing.MerryMan ? SCOUT_BPS_MERRY_MAN : SCOUT_BPS_STRANGER;

        uint256 scoutShare = (hauled * shareBps) / BPS;
        if (scoutShare > 0) loot.safeTransfer(msg.sender, scoutShare);

        _split(hauled - scoutShare);
        emit Raid(msg.sender, hauled, scoutShare, standing);
    }

    /// @dev A fifth becomes wages for the roster, the rest stays in the
    ///      strongbox as permanent backing. With nobody mustered there is
    ///      nothing to pay wages to, so all of it backs the token.
    function _split(uint256 net) internal {
        uint256 wages = (net * WAGE_BPS) / BPS;
        if (wages > 0 && totalWeight > 0) {
            uint256 delta = (wages * ACC) / totalWeight;
            if (delta > 0) {
                accWagePerWeight += delta;
                wagePool += wages;
            }
        }
    }

    // ------------------------------------------------------------------
    // Emptying it again
    // ------------------------------------------------------------------

    /// @notice Lock `amount` TUCK here forever and take your share of the loot.
    ///         Requires an ERC20 approval of `amount` TUCK to this contract.
    /// @dev A plain transfer to this address cannot be credited — a standard
    ///      ERC20 gives the recipient no callback — so the claim must pull.
    function splitLoot(uint256 amount) external nonReentrant returns (uint256 lootOut) {
        if (amount == 0) revert NothingToSplit();

        uint256 supply = circulatingSupply();
        // Wages owed to the roster are not part of the strongbox and cannot be
        // split out from under the people who earned them.
        uint256 held = strongbox();
        // `amount` is about to be pulled out of circulation, so it is still
        // counted in `supply` here — the claimant's share is measured against
        // the world as it stands before they leave it.
        lootOut = (held * amount) / supply;
        if (lootOut == 0) revert EmptyStrongbox();

        uint256 sheriffCut;
        if (block.timestamp < UNLOCK_TS) {
            sheriffCut = (lootOut * SHERIFF_CUT_BPS) / BPS;
            lootOut -= sheriffCut;
            totalSheriffCut += sheriffCut;
        }

        totalLocked += amount;
        totalPaidOut += lootOut;

        tuck.safeTransferFrom(msg.sender, address(this), amount);
        loot.safeTransfer(msg.sender, lootOut);

        emit LootSplit(msg.sender, amount, lootOut, sheriffCut);
    }

    // ------------------------------------------------------------------
    // Views for the front end
    // ------------------------------------------------------------------

    /// @notice TUCK still in circulation: everything except what this vault holds.
    /// @dev TUCK sitting in the locked Uniswap pool counts as circulating,
    ///      because it is still buyable — it re-enters hands over time.
    function circulatingSupply() public view returns (uint256) {
        return tuck.totalSupply() - tuck.balanceOf(address(this));
    }

    /// @notice Loot in the strongbox right now — everything the vault holds
    ///         except wages already earmarked for the roster.
    function strongbox() public view returns (uint256) {
        return loot.balanceOf(address(this)) - wagePool;
    }

    /// @notice Wages `who` could draw right now without touching their position.
    function wagesOf(address who) external view returns (uint256) {
        uint256 w = weightOf[who];
        uint256 pending = unclaimedWages[who];
        if (w == 0) return pending;
        if (tuck.balanceOf(who) < roster[who].balance) return pending; // deserted: accrual is forfeit
        return pending + (w * (accWagePerWeight - wageDebt[who])) / ACC;
    }

    /// @notice Loot backing each whole TUCK, before the Sheriff's cut. 18 decimals.
    function lootPerToken() external view returns (uint256) {
        uint256 supply = circulatingSupply();
        if (supply == 0) return 0;
        return (strongbox() * 1e18) / supply;
    }

    /// @notice What `amount` TUCK would pay out if split right now, net of any
    ///         Sheriff's cut. The quote the front end shows before the button.
    function quoteSplit(uint256 amount)
        external
        view
        returns (uint256 lootOut, uint256 sheriffCut)
    {
        uint256 supply = circulatingSupply();
        if (supply == 0 || amount == 0) return (0, 0);
        lootOut = (strongbox() * amount) / supply;
        if (block.timestamp < UNLOCK_TS) {
            sheriffCut = (lootOut * SHERIFF_CUT_BPS) / BPS;
            lootOut -= sheriffCut;
        }
    }

    /// @notice Seconds until the Sheriff stops taking his cut.
    function secondsUntilUnlock() external view returns (uint256) {
        if (block.timestamp >= UNLOCK_TS) return 0;
        return UNLOCK_TS - block.timestamp;
    }

    /// @notice How much `sweep()` would drag in right now — the smaller of what
    ///         the collector holds and what it has approved. Watch this: if it
    ///         falls to zero while fees are accruing, the approval was pulled.
    function sweepable() external view returns (uint256) {
        if (collector == address(0)) return 0;
        uint256 held = loot.balanceOf(collector);
        uint256 allowed = loot.allowance(collector, address(this));
        return held < allowed ? held : allowed;
    }

    /// @notice Whether `who` could lead a haul at this exact moment.
    function canRaid(address who) external view returns (bool) {
        if (address(pons) == address(0) && collector == address(0)) return false;
        uint256 opensAt = lastRaid + RAID_COOLDOWN;
        if (block.timestamp < opensAt) return false;
        uint256 intoWindow = block.timestamp - opensAt;
        Standing standing = standingOf(who);
        if (intoWindow < VETERAN_WINDOW) return standing == Standing.Veteran;
        if (intoWindow < MERRY_MAN_WINDOW) return standing != Standing.Stranger;
        return true;
    }
}
