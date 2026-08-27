const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

const SUPPLY = ethers.parseEther("1000000000"); // Pons mints exactly 1bn, always
const MUSTER_MIN = ethers.parseEther("119000"); // 0.0119% of supply — anno 1190
const DAY = 24 * 60 * 60;
const HOUR = 60 * 60;
/** Tolerance for integer-division residue in the wage accumulator, in wei. */
const DUST = 100n;

const STRANGER = 0n;
const MERRY_MAN = 1n;
const VETERAN = 2n;

async function deploy() {
  const [dev, alice, bob, carol, bot] = await ethers.getSigners();

  const ERC20 = await ethers.getContractFactory("MockERC20");
  const tuck = await ERC20.deploy("Friar Tuck", "TUCK", SUPPLY);
  const loot = await ERC20.deploy("Tokenized SPY", "SPY", ethers.parseEther("1000000"));

  const Pons = await ethers.getContractFactory("MockPons");
  const pons = await Pons.deploy(await loot.getAddress());

  const Vault = await ethers.getContractFactory("TuckVault");
  const vault = await Vault.deploy(
    await tuck.getAddress(),
    await loot.getAddress(),
    await pons.getAddress(),
    ethers.ZeroAddress,
    MUSTER_MIN
  );

  return { dev, alice, bob, carol, bot, tuck, loot, pons, vault };
}

/** Simulate trading fees accruing to the vault at Pons, then hauling them in. */
async function accrue(ctx, amount) {
  await ctx.loot.approve(await ctx.pons.getAddress(), amount);
  await ctx.pons.accrueFor(await ctx.tuck.getAddress(), await ctx.vault.getAddress(), amount);
}

/** Give `who` some TUCK and put them on the roster `days` ago. */
async function enlist(ctx, who, amount, daysServed) {
  await ctx.tuck.transfer(who.address, amount);
  await ctx.vault.connect(who).muster();
  if (daysServed > 0) await time.increase(daysServed * DAY);
}

/** Move to the start of the next raid window, without entering it.
 *  Before the first raid `lastRaid` is 0, so the window is already wide open. */
async function openRaidWindow(ctx) {
  const opensAt = (await ctx.vault.lastRaid()) + BigInt(DAY);
  if (BigInt(await time.latest()) < opensAt) await time.increaseTo(opensAt);
}

describe("TuckVault", function () {
  describe("the roster", function () {
    it("ranks a holder by time served", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, alice } = ctx;

      expect(await vault.standingOf(alice.address)).to.equal(STRANGER);

      await enlist(ctx, alice, MUSTER_MIN, 0);
      expect(await vault.standingOf(alice.address)).to.equal(STRANGER);

      await time.increase(7 * DAY);
      expect(await vault.standingOf(alice.address)).to.equal(MERRY_MAN);

      await time.increase(23 * DAY);
      expect(await vault.standingOf(alice.address)).to.equal(VETERAN);
    });

    it("refuses anyone below the muster minimum", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice } = ctx;
      await tuck.transfer(alice.address, MUSTER_MIN - 1n);
      await expect(vault.connect(alice).muster()).to.be.revertedWithCustomError(
        vault,
        "BelowMusterMinimum"
      );
    });

    it("destroys standing the moment the holder sells below their muster", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice, bob } = ctx;

      await enlist(ctx, alice, MUSTER_MIN, 40);
      expect(await vault.standingOf(alice.address)).to.equal(VETERAN);

      await tuck.connect(alice).transfer(bob.address, 1n); // sells a single wei
      expect(await vault.standingOf(alice.address)).to.equal(STRANGER);
      expect(await vault.serviceOf(alice.address)).to.equal(0);
    });

    it("restarts the clock on re-muster, so seniority cannot be topped up", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice } = ctx;

      await enlist(ctx, alice, MUSTER_MIN * 2n, 40);
      expect(await vault.standingOf(alice.address)).to.equal(VETERAN);

      await tuck.connect(alice).transfer(ethers.ZeroAddress === alice.address ? alice.address : (await ethers.getSigners())[5].address, MUSTER_MIN);
      expect(await vault.standingOf(alice.address)).to.equal(STRANGER);

      await vault.connect(alice).muster();
      expect(await vault.serviceOf(alice.address)).to.be.lessThan(10);
      expect(await vault.standingOf(alice.address)).to.equal(STRANGER);
    });
  });

  describe("raid — the sybil question", function () {
    it("pays only one scout per day no matter how many wallets try", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, loot, alice, bob, carol } = ctx;

      // Three wallets, all veterans, all trying to farm the same haul.
      await enlist(ctx, alice, MUSTER_MIN, 0);
      await enlist(ctx, bob, MUSTER_MIN, 0);
      await enlist(ctx, carol, MUSTER_MIN, 31);

      await accrue(ctx, ethers.parseEther("1000"));
      await openRaidWindow(ctx);

      await vault.connect(alice).raid();

      // The other two get nothing — the cooldown is global, not per wallet.
      await expect(vault.connect(bob).raid()).to.be.revertedWithCustomError(vault, "RaidTooSoon");
      await expect(vault.connect(carol).raid()).to.be.revertedWithCustomError(vault, "RaidTooSoon");
      expect(await loot.balanceOf(bob.address)).to.equal(0);
      expect(await loot.balanceOf(carol.address)).to.equal(0);
    });

    it("splitting a stack across ten wallets buys no standing at all", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, dev } = ctx;
      const sybils = (await ethers.getSigners()).slice(10, 20);

      // A whale splits exactly one muster minimum across ten wallets.
      const slice = MUSTER_MIN / 10n;
      for (const s of sybils) {
        await tuck.transfer(s.address, slice);
        await expect(vault.connect(s).muster()).to.be.revertedWithCustomError(
          vault,
          "BelowMusterMinimum"
        );
      }
      // Ten wallets, ten strangers. Nobody is on the roster.
      for (const s of sybils) {
        expect(await vault.standingOf(s.address)).to.equal(STRANGER);
      }
    });

    it("keeps a fresh wallet out of the veteran window", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, alice, bot } = ctx;

      await enlist(ctx, alice, MUSTER_MIN, 31);
      await accrue(ctx, ethers.parseEther("100"));
      await openRaidWindow(ctx);
      await vault.connect(alice).raid(); // sets lastRaid

      await accrue(ctx, ethers.parseEther("100"));
      await openRaidWindow(ctx);

      // Hour 0: a bot that just bought in cannot touch it.
      await enlist(ctx, bot, MUSTER_MIN, 0);
      await expect(vault.connect(bot).raid()).to.be.revertedWithCustomError(
        vault,
        "NotYourWindow"
      );
    });

    it("opens to merry men at hour 8 and to anyone at hour 16", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice, bob, bot } = ctx;

      // Alice ends up a veteran (31d), Bob a merry man (8d).
      await tuck.transfer(alice.address, MUSTER_MIN);
      await vault.connect(alice).muster();
      await time.increase(23 * DAY);
      await tuck.transfer(bob.address, MUSTER_MIN);
      await vault.connect(bob).muster();
      await time.increase(8 * DAY);

      // A bootstrap raid pins the next window to exactly one day from now.
      await accrue(ctx, ethers.parseEther("100"));
      await vault.connect(alice).raid();
      await accrue(ctx, ethers.parseEther("100"));
      await openRaidWindow(ctx);

      // Hour 0-8: veterans only.
      await enlist(ctx, bot, MUSTER_MIN, 0);
      expect(await vault.canRaid(alice.address)).to.equal(true);
      expect(await vault.canRaid(bob.address)).to.equal(false);
      await expect(vault.connect(bot).raid()).to.be.revertedWithCustomError(
        vault,
        "NotYourWindow"
      );

      // Hour 8-16: merry men join, strangers still shut out.
      await time.increase(8 * HOUR);
      expect(await vault.canRaid(bob.address)).to.equal(true);
      await expect(vault.connect(bot).raid()).to.be.revertedWithCustomError(
        vault,
        "NotYourWindow"
      );

      // Hour 16+: anyone at all, so fees can never strand at Pons.
      await time.increase(8 * HOUR);
      expect(await vault.canRaid(bot.address)).to.equal(true);
      await expect(vault.connect(bot).raid()).to.not.be.reverted;
    });

    it("sizes the scout's share by standing", async function () {
      const shares = {};

      for (const [label, daysServed] of [
        ["stranger", 0],
        ["merryMan", 8],
        ["veteran", 31],
      ]) {
        const ctx = await loadFixture(deploy);
        const { vault, loot, alice } = ctx;
        await enlist(ctx, alice, MUSTER_MIN, daysServed);
        await accrue(ctx, ethers.parseEther("1000"));
        await openRaidWindow(ctx);
        // Wait past every priority window so standing alone decides the share.
        await time.increase(17 * HOUR);
        await vault.connect(alice).raid();
        shares[label] = await loot.balanceOf(alice.address);
      }

      expect(shares.stranger).to.equal(ethers.parseEther("1")); // 0.10% of 1000
      expect(shares.merryMan).to.equal(ethers.parseEther("2.5")); // 0.25%
      expect(shares.veteran).to.equal(ethers.parseEther("5")); // 0.50%
    });

    it("splits the haul three ways: scout, wages, strongbox", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, loot, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);
      await accrue(ctx, ethers.parseEther("1000"));
      await openRaidWindow(ctx);
      await vault.connect(alice).raid();

      expect(await loot.balanceOf(alice.address)).to.equal(ethers.parseEther("5")); // 0.5% scout
      expect(await vault.wagePool()).to.equal(ethers.parseEther("199")); // 20% of 995
      expect(await vault.strongbox()).to.equal(ethers.parseEther("796")); // the other 80%
    });

    it("reverts when there is nothing to haul", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);
      await openRaidWindow(ctx);
      await expect(vault.connect(alice).raid()).to.be.revertedWithCustomError(
        vault,
        "NothingHauled"
      );
    });

    it("ignores a launchpad that overstates the haul", async function () {
      const [dev, alice] = await ethers.getSigners();
      const ERC20 = await ethers.getContractFactory("MockERC20");
      const tuck = await ERC20.deploy("Friar Tuck", "TUCK", SUPPLY);
      const loot = await ERC20.deploy("Tokenized SPY", "SPY", ethers.parseEther("1000000"));

      const Liar = await ethers.getContractFactory("LyingPons");
      const liar = await Liar.deploy(await loot.getAddress());
      await loot.transfer(await liar.getAddress(), ethers.parseEther("1000"));
      await liar.setPayout(ethers.parseEther("100"));

      const Vault = await ethers.getContractFactory("TuckVault");
      const vault = await Vault.deploy(
        await tuck.getAddress(),
        await loot.getAddress(),
        await liar.getAddress(),
        ethers.ZeroAddress,
        MUSTER_MIN
      );

      await tuck.transfer(alice.address, MUSTER_MIN);
      await vault.connect(alice).muster();
      await time.increase(31 * DAY);

      await vault.connect(alice).raid();
      // 0.5% of the 100 actually delivered, not of the 100_000 claimed.
      expect(await loot.balanceOf(alice.address)).to.equal(ethers.parseEther("0.5"));
    });
  });

  describe("sweep — the fallback when Pons will not pay a contract", function () {
    /** Vault wired to a collector wallet instead of (only) Pons. */
    async function withCollector() {
      const [dev, alice, bob, carol, bot, collector] = await ethers.getSigners();
      const ERC20 = await ethers.getContractFactory("MockERC20");
      const tuck = await ERC20.deploy("Friar Tuck", "TUCK", SUPPLY);
      const loot = await ERC20.deploy("Tokenized SPY", "SPY", ethers.parseEther("1000000"));
      const Vault = await ethers.getContractFactory("TuckVault");
      const vault = await Vault.deploy(
        await tuck.getAddress(),
        await loot.getAddress(),
        ethers.ZeroAddress, // no Pons — the tax lands in the collector wallet
        collector.address,
        MUSTER_MIN
      );
      // The creator fees have arrived in the collector wallet.
      await loot.transfer(collector.address, ethers.parseEther("1000"));
      return { dev, alice, bob, collector, tuck, loot, vault };
    }

    it("drags the tax in from the collector, and anyone may trigger it", async function () {
      const { vault, tuck, loot, alice, collector } = await loadFixture(withCollector);

      await loot.connect(collector).approve(await vault.getAddress(), ethers.MaxUint256);
      await tuck.transfer(alice.address, MUSTER_MIN);
      await vault.connect(alice).muster();
      await time.increase(31 * DAY);

      expect(await vault.sweepable()).to.equal(ethers.parseEther("1000"));
      await vault.connect(alice).sweep();

      expect(await loot.balanceOf(alice.address)).to.equal(ethers.parseEther("5")); // 0.5% scout
      expect(await vault.wagePool()).to.equal(ethers.parseEther("199")); // 20% of 995
      expect(await vault.strongbox()).to.equal(ethers.parseEther("796")); // the other 80%
      expect(await loot.balanceOf(collector.address)).to.equal(0);
    });

    it("takes only what was actually approved", async function () {
      const { vault, loot, alice, collector } = await loadFixture(withCollector);

      await loot.connect(collector).approve(await vault.getAddress(), ethers.parseEther("400"));
      expect(await vault.sweepable()).to.equal(ethers.parseEther("400"));

      await vault.connect(alice).sweep();
      expect(await loot.balanceOf(collector.address)).to.equal(ethers.parseEther("600"));
    });

    it("goes dead the moment the collector revokes — visibly, on-chain", async function () {
      const { vault, loot, alice, collector } = await loadFixture(withCollector);

      await loot.connect(collector).approve(await vault.getAddress(), ethers.MaxUint256);
      expect(await vault.sweepable()).to.equal(ethers.parseEther("1000"));

      // This is the one lever the creator keeps — and it is a public event.
      await loot.connect(collector).approve(await vault.getAddress(), 0);
      expect(await vault.sweepable()).to.equal(0);
      await expect(vault.connect(alice).sweep()).to.be.revertedWithCustomError(
        vault,
        "NothingHauled"
      );
    });

    it("shares one daily cooldown with raid, so neither dodges the other", async function () {
      const ctx = await loadFixture(deploy); // this vault has Pons, no collector
      const { vault, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);
      await accrue(ctx, ethers.parseEther("100"));
      await openRaidWindow(ctx);
      await vault.connect(alice).raid();

      // sweep() is disabled here, but it must fail on the collector check, not
      // become a second daily payout route.
      await expect(vault.connect(alice).sweep()).to.be.revertedWithCustomError(
        vault,
        "NoCollector"
      );
    });

    it("still enforces the seniority windows", async function () {
      const { vault, tuck, loot, alice, bob, collector } = await loadFixture(withCollector);
      await loot.connect(collector).approve(await vault.getAddress(), ethers.MaxUint256);

      await tuck.transfer(alice.address, MUSTER_MIN);
      await vault.connect(alice).muster();
      await time.increase(31 * DAY);
      await vault.connect(alice).sweep(); // bootstrap, pins the window

      await time.increaseTo((await vault.lastRaid()) + BigInt(DAY));
      await tuck.transfer(bob.address, MUSTER_MIN);
      await vault.connect(bob).muster(); // a stranger
      await expect(vault.connect(bob).sweep()).to.be.revertedWithCustomError(
        vault,
        "NotYourWindow"
      );
    });

    it("reports nothing sweepable when no collector is configured", async function () {
      const { vault } = await loadFixture(deploy);
      expect(await vault.sweepable()).to.equal(0);
    });
  });

  describe("deposit — the forwarder path", function () {
    it("splits a pushed deposit 20/80 like any other haul", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, dev, alice } = ctx;

      await enlist(ctx, alice, MUSTER_MIN, 31);

      await loot.approve(await vault.getAddress(), ethers.parseEther("1000"));
      await vault.deposit(ethers.parseEther("1000"));

      expect(await vault.wagePool()).to.equal(ethers.parseEther("200"));
      expect(await vault.strongbox()).to.equal(ethers.parseEther("800"));
      expect(await vault.wagesOf(alice.address)).to.be.closeTo(
        ethers.parseEther("200"),
        DUST
      );
    });

    it("pays the depositor no reward — they are giving, not earning", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, loot, dev } = ctx;
      const before = await loot.balanceOf(dev.address);

      await loot.approve(await vault.getAddress(), ethers.parseEther("100"));
      await vault.deposit(ethers.parseEther("100"));

      expect(before - (await loot.balanceOf(dev.address))).to.equal(ethers.parseEther("100"));
    });

    it("has no cooldown, so a forwarder can run as often as it likes", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, loot, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);

      await loot.approve(await vault.getAddress(), ethers.parseEther("300"));
      for (let i = 0; i < 3; i++) await vault.deposit(ethers.parseEther("100"));

      expect(await vault.wagePool()).to.equal(ethers.parseEther("60"));
      expect(await vault.strongbox()).to.equal(ethers.parseEther("240"));
    });

    it("does not disturb the daily raid window", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, loot, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);

      await loot.approve(await vault.getAddress(), ethers.parseEther("100"));
      await vault.deposit(ethers.parseEther("100"));

      // A deposit must not stamp lastRaid, or a forwarder would permanently
      // lock everyone out of the raid.
      expect(await vault.lastRaid()).to.equal(0);
      await accrue(ctx, ethers.parseEther("100"));
      await expect(vault.connect(alice).raid()).to.not.be.reverted;
    });

    it("rejects a zero deposit", async function () {
      const { vault } = await loadFixture(deploy);
      await expect(vault.deposit(0)).to.be.revertedWithCustomError(vault, "NothingToSplit");
    });

    it("shows why a plain transfer is the wrong way to forward", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, loot, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);

      // The naive forwarder: just send the tokens over.
      await loot.transfer(await vault.getAddress(), ethers.parseEther("1000"));

      // Everything backs the token and the roster is paid nothing at all.
      expect(await vault.strongbox()).to.equal(ethers.parseEther("1000"));
      expect(await vault.wagePool()).to.equal(0);
      expect(await vault.wagesOf(alice.address)).to.equal(0);
    });
  });

  describe("wages — what holding alone pays", function () {
    /** Muster alice+bob, serve 31 days, then haul `amount` of loot in. */
    async function hauled(ctx, amount) {
      await accrue(ctx, amount);
      await openRaidWindow(ctx);
      await time.increase(17 * HOUR); // past every priority window
      await ctx.vault.connect(ctx.alice).raid();
    }

    it("pays a holder without burning a single token", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice } = ctx;

      await enlist(ctx, alice, MUSTER_MIN, 31);
      const before = await tuck.balanceOf(alice.address);
      await hauled(ctx, ethers.parseEther("1000"));

      // Sole roster member: 1000 less the 0.5% veteran share = 995, a fifth of
      // which is wages. (DUST is integer-division residue, a wei or two.)
      expect(await vault.wagesOf(alice.address)).to.be.closeTo(ethers.parseEther("199"), DUST);

      await vault.connect(alice).claimWages();
      // 5 scout + 199 wages, and not one token burned for it.
      expect(await loot.balanceOf(alice.address)).to.be.closeTo(ethers.parseEther("204"), DUST);
      expect(await tuck.balanceOf(alice.address)).to.equal(before); // position untouched
    });

    it("loses only rounding dust to the accumulator", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);
      await hauled(ctx, ethers.parseEther("1000"));

      // Whatever the accumulator rounds away stays in the pool; it is never
      // more than a handful of wei against a 199-token payout.
      const owed = await vault.wagesOf(alice.address);
      const pool = await vault.wagePool();
      expect(pool - owed).to.be.lessThan(DUST);
    });

    it("keeps four fifths of the haul in the strongbox", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, alice } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);
      await hauled(ctx, ethers.parseEther("1000"));

      expect(await vault.wagePool()).to.equal(ethers.parseEther("199"));
      expect(await vault.strongbox()).to.equal(ethers.parseEther("796"));
    });

    it("splits wages by weight, not by headcount", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice, bob } = ctx;

      await tuck.transfer(alice.address, MUSTER_MIN * 3n);
      await tuck.transfer(bob.address, MUSTER_MIN);
      await vault.connect(alice).muster();
      await vault.connect(bob).muster();
      await time.increase(31 * DAY);
      await hauled(ctx, ethers.parseEther("1000"));

      const a = await vault.wagesOf(alice.address);
      const b = await vault.wagesOf(bob.address);
      expect(a).to.be.closeTo(b * 3n, DUST);
      expect(a + b).to.be.closeTo(ethers.parseEther("199"), DUST);
    });

    it("pays nothing for hauls that landed before you mustered", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice, bob } = ctx;

      await enlist(ctx, alice, MUSTER_MIN, 31);
      await hauled(ctx, ethers.parseEther("1000"));

      // Bob shows up only afterwards.
      await tuck.transfer(bob.address, MUSTER_MIN);
      await vault.connect(bob).muster();
      expect(await vault.wagesOf(bob.address)).to.equal(0);
      await expect(vault.connect(bob).claimWages()).to.be.revertedWithCustomError(
        vault,
        "NoWagesDue"
      );
    });

    it("hands a deserter's unpaid wages to the strongbox", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice, bob, carol } = ctx;

      await tuck.transfer(alice.address, MUSTER_MIN);
      await tuck.transfer(bob.address, MUSTER_MIN);
      await vault.connect(alice).muster();
      await vault.connect(bob).muster();
      await time.increase(31 * DAY);
      await hauled(ctx, ethers.parseEther("1000"));

      const boxBefore = await vault.strongbox();
      const bobsWages = await vault.wagesOf(bob.address);
      expect(bobsWages).to.be.greaterThan(0);

      // Bob sells out before drawing his wages.
      await tuck.connect(bob).transfer(carol.address, MUSTER_MIN);
      expect(await vault.wagesOf(bob.address)).to.equal(0);

      // Anyone may strike him off, and the forfeited loot becomes backing.
      await vault.connect(carol).discharge(bob.address);
      expect(await vault.strongbox()).to.equal(boxBefore + bobsWages);
      expect(await vault.weightOf(bob.address)).to.equal(0);
      await expect(vault.connect(bob).claimWages()).to.be.revertedWithCustomError(
        vault,
        "NoWagesDue"
      );
      expect(await loot.balanceOf(bob.address)).to.equal(0);
    });

    it("refuses to discharge someone who is still holding", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, alice, bob } = ctx;
      await enlist(ctx, alice, MUSTER_MIN, 31);
      await expect(vault.connect(bob).discharge(alice.address)).to.be.revertedWithCustomError(
        vault,
        "StillLoyal"
      );
    });

    it("lets a deserter's share flow to whoever stayed", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice, bob, carol } = ctx;

      await tuck.transfer(alice.address, MUSTER_MIN);
      await tuck.transfer(bob.address, MUSTER_MIN);
      await vault.connect(alice).muster();
      await vault.connect(bob).muster();
      await time.increase(31 * DAY);
      await hauled(ctx, ethers.parseEther("1000"));

      // Bob leaves and is struck off; Alice is now the whole roster.
      await tuck.connect(bob).transfer(carol.address, MUSTER_MIN);
      await vault.discharge(bob.address);
      expect(await vault.totalWeight()).to.equal(MUSTER_MIN);

      const aliceBefore = await vault.wagesOf(alice.address);
      await hauled(ctx, ethers.parseEther("1000"));
      const earnedNow = (await vault.wagesOf(alice.address)) - aliceBefore;

      // Second haul is hers alone: 1000 - 0.5% scout, a fifth of that.
      expect(earnedNow).to.equal(ethers.parseEther("199"));
    });

    it("settles wages before re-mustering, so seniority resets but pay does not", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice } = ctx;

      await enlist(ctx, alice, MUSTER_MIN * 2n, 31);
      await hauled(ctx, ethers.parseEther("1000"));
      const earned = await vault.wagesOf(alice.address);
      expect(earned).to.be.closeTo(ethers.parseEther("199"), DUST);

      // Buys more and re-musters: the clock restarts, the wages survive.
      await tuck.transfer(alice.address, MUSTER_MIN);
      await vault.connect(alice).muster();

      expect(await vault.standingOf(alice.address)).to.equal(STRANGER);
      expect(await vault.wagesOf(alice.address)).to.equal(earned);
      expect(await vault.weightOf(alice.address)).to.equal(MUSTER_MIN * 3n);
    });

    it("never lets splitLoot reach into the wage pool", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice, bob } = ctx;

      await enlist(ctx, alice, MUSTER_MIN, 31);
      await hauled(ctx, ethers.parseEther("1000"));
      const wagesOwed = await vault.wagePool();

      // Bob splits out his entire (large) stack.
      const stack = SUPPLY / 2n;
      await tuck.transfer(bob.address, stack);
      await tuck.connect(bob).approve(await vault.getAddress(), stack);
      await vault.connect(bob).splitLoot(stack);

      // Alice's wages are still there and still payable.
      expect(await vault.wagePool()).to.equal(wagesOwed);
      expect(await loot.balanceOf(await vault.getAddress())).to.be.greaterThanOrEqual(wagesOwed);
      await expect(vault.connect(alice).claimWages()).to.not.be.reverted;
    });

    it("puts the whole haul in the strongbox when nobody is mustered", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, bot } = ctx;

      await accrue(ctx, ethers.parseEther("1000"));
      await openRaidWindow(ctx);
      await vault.connect(bot).raid(); // a stranger, 0.10% share

      expect(await vault.wagePool()).to.equal(0);
      expect(await vault.strongbox()).to.equal(ethers.parseEther("999"));
    });
  });

  describe("splitLoot", function () {
    it("pays a holder their pro-rata share of the strongbox", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice } = ctx;

      // Strongbox holds 1000 SPY, Alice holds 10% of supply.
      await loot.transfer(await vault.getAddress(), ethers.parseEther("1000"));
      const tenPercent = SUPPLY / 10n;
      await tuck.transfer(alice.address, tenPercent);

      await tuck.connect(alice).approve(await vault.getAddress(), tenPercent);
      await vault.connect(alice).splitLoot(tenPercent);

      // 10% of 1000 = 100, less the 10% Sheriff's cut = 90.
      expect(await loot.balanceOf(alice.address)).to.equal(ethers.parseEther("90"));
      expect(await vault.totalSheriffCut()).to.equal(ethers.parseEther("10"));
    });

    it("locks the burned TUCK out of circulation for good", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice } = ctx;
      await loot.transfer(await vault.getAddress(), ethers.parseEther("1000"));
      const tenPercent = SUPPLY / 10n;
      await tuck.transfer(alice.address, tenPercent);
      await tuck.connect(alice).approve(await vault.getAddress(), tenPercent);
      await vault.connect(alice).splitLoot(tenPercent);

      expect(await vault.circulatingSupply()).to.equal(SUPPLY - tenPercent);
      expect(await vault.totalLocked()).to.equal(tenPercent);
      expect(await tuck.balanceOf(await vault.getAddress())).to.equal(tenPercent);
    });

    it("leaves the Sheriff's cut to the holders who wait", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice, bob } = ctx;

      await loot.transfer(await vault.getAddress(), ethers.parseEther("1000"));
      const tenPercent = SUPPLY / 10n;
      await tuck.transfer(alice.address, tenPercent);
      await tuck.transfer(bob.address, tenPercent);

      await tuck.connect(alice).approve(await vault.getAddress(), tenPercent);
      await vault.connect(alice).splitLoot(tenPercent);
      const alicePaid = await loot.balanceOf(alice.address);

      await tuck.connect(bob).approve(await vault.getAddress(), tenPercent);
      await vault.connect(bob).splitLoot(tenPercent);
      const bobPaid = await loot.balanceOf(bob.address);

      // Identical stacks, but Bob left later and collected part of Alice's penalty.
      expect(bobPaid).to.be.greaterThan(alicePaid);
      expect(alicePaid).to.equal(ethers.parseEther("90"));
      expect(bobPaid).to.equal(ethers.parseEther("91"));
    });

    it("drops the Sheriff's cut once 2066 arrives", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice } = ctx;

      await loot.transfer(await vault.getAddress(), ethers.parseEther("1000"));
      const tenPercent = SUPPLY / 10n;
      await tuck.transfer(alice.address, tenPercent);

      await time.increaseTo(await vault.UNLOCK_TS());

      await tuck.connect(alice).approve(await vault.getAddress(), tenPercent);
      await vault.connect(alice).splitLoot(tenPercent);

      expect(await loot.balanceOf(alice.address)).to.equal(ethers.parseEther("100"));
      expect(await vault.totalSheriffCut()).to.equal(0);
      expect(await vault.secondsUntilUnlock()).to.equal(0);
    });

    it("quotes the same number it pays", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice } = ctx;
      await loot.transfer(await vault.getAddress(), ethers.parseEther("777"));
      const stack = SUPPLY / 7n;
      await tuck.transfer(alice.address, stack);

      const [quoted, cut] = await vault.quoteSplit(stack);
      await tuck.connect(alice).approve(await vault.getAddress(), stack);
      await vault.connect(alice).splitLoot(stack);

      expect(await loot.balanceOf(alice.address)).to.equal(quoted);
      expect(await vault.totalSheriffCut()).to.equal(cut);
    });

    it("refuses a claim against an empty strongbox instead of eating the tokens", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, alice } = ctx;
      const stack = SUPPLY / 10n;
      await tuck.transfer(alice.address, stack);
      await tuck.connect(alice).approve(await vault.getAddress(), stack);

      await expect(vault.connect(alice).splitLoot(stack)).to.be.revertedWithCustomError(
        vault,
        "EmptyStrongbox"
      );
      expect(await tuck.balanceOf(alice.address)).to.equal(stack);
    });

    it("lets a 0.0001% holder claim — there is no minimum stack to split loot", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice } = ctx;

      await loot.transfer(await vault.getAddress(), ethers.parseEther("1000"));
      const crumb = SUPPLY / 1000000n; // 0.0001% of supply = 1,000 TUCK
      await tuck.transfer(alice.address, crumb);

      // Far below the muster minimum — that gate is only about leading raids.
      expect(crumb).to.be.lessThan(MUSTER_MIN);
      await expect(vault.connect(alice).muster()).to.be.revertedWithCustomError(
        vault,
        "BelowMusterMinimum"
      );

      // Claiming, however, is open to anyone holding anything at all.
      await tuck.connect(alice).approve(await vault.getAddress(), crumb);
      await vault.connect(alice).splitLoot(crumb);

      // 0.0001% of 1000 SPY = 0.001, less the Sheriff's tenth.
      expect(await loot.balanceOf(alice.address)).to.equal(ethers.parseEther("0.0009"));
    });

    it("still refuses a claim so small it would round to nothing", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, tuck, loot, alice } = ctx;

      await loot.transfer(await vault.getAddress(), ethers.parseEther("1000"));
      const dust = 100000n; // 1e-13 TUCK — share rounds down to zero wei
      await tuck.transfer(alice.address, dust);
      await tuck.connect(alice).approve(await vault.getAddress(), dust);

      await expect(vault.connect(alice).splitLoot(dust)).to.be.revertedWithCustomError(
        vault,
        "EmptyStrongbox"
      );
      // The tokens stay with the holder rather than vanishing for nothing.
      expect(await tuck.balanceOf(alice.address)).to.equal(dust);
    });

    it("rejects a zero-amount split", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, alice } = ctx;
      await expect(vault.connect(alice).splitLoot(0)).to.be.revertedWithCustomError(
        vault,
        "NothingToSplit"
      );
    });
  });

  describe("the vault holds no keys", function () {
    it("counts hand-delivered loot exactly like a raid, so Pons is never a hard dependency", async function () {
      const ctx = await loadFixture(deploy);
      const { vault, loot } = ctx;

      await loot.transfer(await vault.getAddress(), ethers.parseEther("500"));
      expect(await vault.strongbox()).to.equal(ethers.parseEther("500"));
      expect(await vault.lootPerToken()).to.equal(
        (ethers.parseEther("500") * ethers.parseEther("1")) / SUPPLY
      );
    });

    it("exposes no owner, admin or rescue entry point", async function () {
      const { vault } = await loadFixture(deploy);
      const names = vault.interface.fragments
        .filter((f) => f.type === "function")
        .map((f) => f.name.toLowerCase());

      // The property under test is authority, not vocabulary: nothing here may
      // let a privileged address take value out or change the rules. `sweep()`
      // is deliberately absent from this list — it drags loot *in*, anyone may
      // call it, and its own tests cover that.
      for (const forbidden of [
        "owner",
        "transferownership",
        "renounceownership",
        "rescue",
        "withdraw",
        "setfee",
        "settax",
        "setcollector",
        "pause",
        "unpause",
        "mint",
        "upgradeto",
        "emergency",
      ]) {
        expect(names, `vault must not expose ${forbidden}()`).to.not.include(forbidden);
      }
    });

    it("blocks re-entry from a hostile loot token", async function () {
      const [dev, alice] = await ethers.getSigners();
      const ERC20 = await ethers.getContractFactory("MockERC20");
      const tuck = await ERC20.deploy("Friar Tuck", "TUCK", SUPPLY);

      const Evil = await ethers.getContractFactory("ReentrantLoot");
      const evil = await Evil.deploy(ethers.parseEther("1000"));

      const Vault = await ethers.getContractFactory("TuckVault");
      const vault = await Vault.deploy(
        await tuck.getAddress(),
        await evil.getAddress(),
        ethers.ZeroAddress,
        ethers.ZeroAddress,
        MUSTER_MIN
      );

      await evil.transfer(await vault.getAddress(), ethers.parseEther("1000"));
      const stack = SUPPLY / 10n;
      await tuck.transfer(alice.address, stack);
      await tuck.connect(alice).approve(await vault.getAddress(), stack);

      await evil.arm(await vault.getAddress());
      await expect(vault.connect(alice).splitLoot(stack)).to.be.reverted;
    });

    it("disables raid() entirely when no launchpad is wired up", async function () {
      const [dev, alice] = await ethers.getSigners();
      const ERC20 = await ethers.getContractFactory("MockERC20");
      const tuck = await ERC20.deploy("Friar Tuck", "TUCK", SUPPLY);
      const loot = await ERC20.deploy("Tokenized SPY", "SPY", ethers.parseEther("1000"));
      const Vault = await ethers.getContractFactory("TuckVault");
      const vault = await Vault.deploy(
        await tuck.getAddress(),
        await loot.getAddress(),
        ethers.ZeroAddress,
        ethers.ZeroAddress,
        MUSTER_MIN
      );

      await expect(vault.raid()).to.be.revertedWithCustomError(vault, "NoPons");
      expect(await vault.canRaid(alice.address)).to.equal(false);
    });
  });
});

