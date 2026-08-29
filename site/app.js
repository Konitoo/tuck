/**
 * $TUCK Vault — dashboard and claim interface.
 *
 * No libraries. Talks to the chain through whatever wallet the browser injects
 * (window.ethereum) using raw eth_call / eth_sendTransaction, with the ABI
 * encoded by hand. Every selector below was generated from the contract source
 * with `ethers.id(signature).slice(0,10)` — see README.
 *
 * Until the contracts are deployed, CONFIG.vault is null and the page runs in
 * a clearly-labelled preview mode with illustrative numbers.
 */
(function () {
  "use strict";

  // ── configuration ────────────────────────────────────────────────────
  // Fill these in after deploying, then the page goes live on its own.
  var CONFIG = {
    vault: null, // "0x…" TuckVault
    tuck: null, // "0x…" the Pons-launched token
    loot: null, // "0x…" the tokenized stock it is paired against
    chainId: "0x1237", // 4663 — Robinhood Chain mainnet
    chainName: "Robinhood Chain",
    lootSymbol: "SPY",
    // Public JSON-RPC endpoint. Without it the page can only read the chain
    // through a connected wallet; with it, anyone can look up any address
    // without connecting anything.
    // Robinhood's own public endpoint is rate limited and documented for
    // wallets and quick tests, not production traffic — swap in a dedicated
    // Alchemy/QuickNode URL before the launch gets busy.
    rpc: "https://rpc.mainnet.chain.robinhood.com",
  };

  var SEL = {
    strongbox: "0xb4d7cc3c",
    wagePool: "0x7fa35693",
    totalLocked: "0x56891412",
    totalPaidOut: "0x1357e1dc",
    totalSheriffCut: "0xb57be5e8",
    circulatingSupply: "0x9358928b",
    lootPerToken: "0x9f3bff12",
    totalWeight: "0x96c82e57",
    lastRaid: "0x6002ec08",
    musterMinimum: "0xd4eb8ba2",
    wagesOf: "0x9fbf56d2",
    standingOf: "0x2254f925",
    serviceOf: "0xfe9b11ec",
    canRaid: "0xc84ede71",
    quoteSplit: "0x44b08fa7",
    muster: "0xe67eaa7a",
    claimWages: "0xca1c7238",
    raid: "0xa7db742f",
    sweep: "0x35faa416",
    deposit: "0xb6b55f25",
    sweepable: "0xfc5d38c5",
    collector: "0x913e77ad",
    splitLoot: "0x3e78ea7a",
    balanceOf: "0x70a08231",
    allowance: "0xdd62ed3e",
    approve: "0x095ea7b3",
    totalSupply: "0x18160ddd",
  };

  var MAX_UINT = "0x" + "f".repeat(64);
  var DAY = 86400,
    HOUR = 3600;
  var STANDING = ["Stranger", "Merry Man", "Veteran"];
  var SCOUT_BPS = [10, 25, 50];

  // ── tiny abi helpers ─────────────────────────────────────────────────
  function padAddr(a) {
    return a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  }
  function padUint(v) {
    return BigInt(v).toString(16).padStart(64, "0");
  }
  function decUint(hex, word) {
    var w = hex.replace(/^0x/, "").substr((word || 0) * 64, 64);
    return w ? BigInt("0x" + w) : 0n;
  }

  var eth = window.ethereum || null;
  var account = null; // the connected wallet, if any — required to sign anything
  var viewing = null; // the address currently on screen; may be someone else's

  var ADDR_RE = /^0x[0-9a-fA-F]{40}$/;

  /** Read the chain over plain JSON-RPC, no wallet involved. */
  function rpcCall(to, data) {
    return fetch(CONFIG.rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "eth_call",
        params: [{ to: to, data: data }, "latest"],
      }),
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (j.error) throw new Error(j.error.message || "rpc error");
        return j.result;
      });
  }

  /** Reads go through the wallet when one is connected, otherwise the RPC. */
  function call(to, data) {
    if (eth && account) {
      return eth.request({ method: "eth_call", params: [{ to: to, data: data }, "latest"] });
    }
    if (CONFIG.rpc) return rpcCall(to, data);
    return Promise.reject(new Error("no wallet connected and no RPC configured"));
  }

  /** Writes always need a connected wallet. */
  function send(to, data) {
    return eth.request({
      method: "eth_sendTransaction",
      params: [{ from: account, to: to, data: data }],
    });
  }

  function canRead() {
    return !!(CONFIG.vault && (CONFIG.rpc || (eth && account)));
  }

  // ── formatting ───────────────────────────────────────────────────────
  var nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  var nf2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  var nf4 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

  function toNum(bi, decimals) {
    return Number(bi) / Math.pow(10, decimals === undefined ? 18 : decimals);
  }
  function fmtToken(bi) {
    var n = toNum(bi);
    if (n === 0) return "0";
    if (n >= 1e9) return nf2.format(n / 1e9) + "B";
    if (n >= 1e6) return nf2.format(n / 1e6) + "M";
    if (n >= 1000) return nf.format(n);
    if (n >= 1) return nf2.format(n);
    return nf4.format(n);
  }
  function fmtDuration(secs) {
    secs = Number(secs);
    if (secs <= 0) return "—";
    var d = Math.floor(secs / DAY),
      h = Math.floor((secs % DAY) / HOUR),
      m = Math.floor((secs % HOUR) / 60);
    if (d > 0) return d + "d " + h + "h";
    if (h > 0) return h + "h " + m + "m";
    return m + "m";
  }
  function $(id) {
    return document.getElementById(id);
  }
  function set(id, txt) {
    var el = $(id);
    if (el) el.textContent = txt;
  }

  // ── preview numbers, used until the contracts exist ───────────────────
  // Sized as if the quote asset trades around $500 a share, so a ~$250k
  // strongbox is roughly 500 of them. Illustrative only.
  var PREVIEW = {
    strongbox: 497n * 10n ** 18n,
    wagePool: 124n * 10n ** 17n, // 12.4
    totalLocked: 41_800_000n * 10n ** 18n,
    totalPaidOut: 378n * 10n ** 17n, // 37.8
    totalSheriffCut: 42n * 10n ** 17n, // 4.2
    circulating: 958_200_000n * 10n ** 18n,
    totalWeight: 96_400_000n * 10n ** 18n,
    supply: 1_000_000_000n * 10n ** 18n,
    lastRaid: BigInt(Math.floor(Date.now() / 1000) - 19 * HOUR),
  };

  function renderVault(d) {
    set("mStrongbox", fmtToken(d.strongbox) + " " + CONFIG.lootSymbol);
    set("mWagePool", fmtToken(d.wagePool) + " " + CONFIG.lootSymbol);
    set("mBurned", fmtToken(d.totalLocked) + " TUCK");
    set("mCirculating", fmtToken(d.circulating) + " TUCK");
    set("mPaidOut", fmtToken(d.totalPaidOut) + " " + CONFIG.lootSymbol);
    set("mSheriff", fmtToken(d.totalSheriffCut) + " " + CONFIG.lootSymbol);
    set("mRoster", fmtToken(d.totalWeight) + " TUCK");

    // share of supply permanently locked in the vault
    var burnedPct = d.supply > 0n ? (Number(d.totalLocked) / Number(d.supply)) * 100 : 0;
    set("mBurnedPct", nf2.format(burnedPct) + "% of supply");
    var bar = $("burnBar");
    if (bar) bar.style.width = Math.min(100, burnedPct) + "%";

    // backing per million TUCK
    var backing = d.circulating > 0n ? (Number(d.strongbox) / Number(d.circulating)) * 1e6 : 0;
    set("mBacking", nf4.format(backing) + " " + CONFIG.lootSymbol);

    // next raid window
    var now = Math.floor(Date.now() / 1000);
    var opens = Number(d.lastRaid) + DAY;
    if (now < opens) {
      set("mRaidState", "opens in " + fmtDuration(opens - now));
      set("mRaidWho", "Locked");
    } else {
      var into = now - opens;
      var who = into < 8 * HOUR ? "Veterans only" : into < 16 * HOUR ? "Merry Men and up" : "Open to anyone";
      set("mRaidState", "open · hour " + Math.floor(into / HOUR));
      set("mRaidWho", who);
    }
  }

  var lastPosition = null;

  function renderYou(y) {
    lastPosition = y;
    var own = !!(account && viewing && account.toLowerCase() === viewing.toLowerCase());

    set("yBalance", fmtToken(y.balance) + " TUCK");
    set("yStanding", STANDING[y.standing] || "Stranger");
    set("yService", y.service > 0n ? fmtDuration(y.service) : "not mustered");
    set("yWages", fmtToken(y.wages) + " " + CONFIG.lootSymbol);
    set("yScout", (SCOUT_BPS[y.standing] || 10) / 100 + "% scout's share");

    var share =
      y.circulating > 0n ? (Number(y.balance) / Number(y.circulating)) * Number(y.strongbox) : 0;
    set("yShare", nf4.format(share / 1e18) + " " + CONFIG.lootSymbol);

    var who = $("viewingWho");
    if (who) {
      if (!viewing) {
        who.textContent = "";
        who.className = "viewing";
      } else if (own) {
        who.textContent = "Your wallet · " + short(viewing);
        who.className = "viewing on own";
      } else {
        who.textContent = "Viewing " + short(viewing) + " · read-only";
        who.className = "viewing on";
      }
    }

    updateActions();
  }

  function short(a) {
    return a.slice(0, 6) + "…" + a.slice(-4);
  }

  /** Wipe the position panel when no address is being viewed. */
  function clearYou() {
    lastPosition = null;
    ["yBalance", "yStanding", "yService", "yWages", "yShare", "yScout"].forEach(function (id) {
      set(id, "—");
    });
    var who = $("viewingWho");
    if (who) {
      who.textContent = "";
      who.className = "viewing";
    }
    updateActions();
  }

  /** Buttons act on the connected wallet only — never on a looked-up address. */
  function updateActions() {
    var connected = !!account;
    var own = !!(connected && viewing && account.toLowerCase() === viewing.toLowerCase());
    var y = own ? lastPosition : null;

    $("btnRaid").disabled = !connected;
    $("btnClaimWages").disabled = !connected || !y || y.wages === 0n;
    $("btnMuster").disabled = !connected || !y || y.balance < y.musterMin;
    $("btnSplit").disabled = !connected;

    var hint = $("musterHint");
    if (!connected) {
      hint.textContent = "Connect a wallet to act. Looking things up needs no connection.";
    } else if (!y) {
      hint.textContent = "Showing another address. Switch to your own wallet to act.";
    } else if (y.balance < y.musterMin) {
      hint.textContent = "Needs at least " + fmtToken(y.musterMin) + " TUCK to join the roster.";
    } else if (y.standing > 0) {
      hint.textContent = "On the roster. Selling below your mustered balance resets it.";
    } else {
      hint.textContent = "Eligible. Seniority builds from the moment you muster.";
    }

    var note = $("actionNote");
    if (note) note.style.display = connected ? "none" : "block";
  }

  // ── live mode ────────────────────────────────────────────────────────
  function loadVault() {
    var v = CONFIG.vault;
    return Promise.all([
      call(v, SEL.strongbox),
      call(v, SEL.wagePool),
      call(v, SEL.totalLocked),
      call(v, SEL.totalPaidOut),
      call(v, SEL.totalSheriffCut),
      call(v, SEL.circulatingSupply),
      call(v, SEL.totalWeight),
      call(v, SEL.lastRaid),
      call(CONFIG.tuck, SEL.totalSupply),
    ]).then(function (r) {
      renderVault({
        strongbox: decUint(r[0]),
        wagePool: decUint(r[1]),
        totalLocked: decUint(r[2]),
        totalPaidOut: decUint(r[3]),
        totalSheriffCut: decUint(r[4]),
        circulating: decUint(r[5]),
        totalWeight: decUint(r[6]),
        lastRaid: decUint(r[7]),
        supply: decUint(r[8]),
      });
    });
  }

  function loadYou() {
    if (!viewing) {
      clearYou();
      return Promise.resolve();
    }
    var v = CONFIG.vault,
      a = padAddr(viewing);
    return Promise.all([
      call(CONFIG.tuck, SEL.balanceOf + a),
      call(v, SEL.standingOf + a),
      call(v, SEL.serviceOf + a),
      call(v, SEL.wagesOf + a),
      call(v, SEL.musterMinimum),
      call(v, SEL.circulatingSupply),
      call(v, SEL.strongbox),
    ]).then(function (r) {
      renderYou({
        balance: decUint(r[0]),
        standing: Number(decUint(r[1])),
        service: decUint(r[2]),
        wages: decUint(r[3]),
        musterMin: decUint(r[4]),
        circulating: decUint(r[5]),
        strongbox: decUint(r[6]),
      });
    });
  }

  function refresh() {
    if (!canRead()) {
      renderVault({
        strongbox: PREVIEW.strongbox,
        wagePool: PREVIEW.wagePool,
        totalLocked: PREVIEW.totalLocked,
        totalPaidOut: PREVIEW.totalPaidOut,
        totalSheriffCut: PREVIEW.totalSheriffCut,
        circulating: PREVIEW.circulating,
        totalWeight: PREVIEW.totalWeight,
        lastRaid: PREVIEW.lastRaid,
        supply: PREVIEW.supply,
      });
      if (viewing) {
        renderYou({
          balance: 2_400_000n * 10n ** 18n,
          standing: 1,
          service: BigInt(11 * DAY),
          wages: 31n * 10n ** 16n,
          musterMin: 119_000n * 10n ** 18n,
          circulating: PREVIEW.circulating,
          strongbox: PREVIEW.strongbox,
        });
      } else {
        clearYou();
      }
      return Promise.resolve();
    }
    return loadVault()
      .then(loadYou)
      .catch(function (e) {
        status("Could not read the chain: " + (e.message || e), true);
      });
  }

  /** Point the position panel at an address. Pass null to clear it. */
  function view(addr, remember) {
    if (addr && !ADDR_RE.test(addr)) {
      status("That does not look like an address (needs 0x and 40 hex characters).", true);
      return;
    }
    viewing = addr;
    var input = $("addrInput");
    if (input) input.value = addr || "";

    if (remember !== false) {
      try {
        if (addr) localStorage.setItem("tuck.lastAddr", addr);
        else localStorage.removeItem("tuck.lastAddr");
      } catch (e) {
        /* private mode, blocked storage — not important */
      }
      var url = new URL(location.href);
      if (addr) url.searchParams.set("a", addr);
      else url.searchParams.delete("a");
      history.replaceState(null, "", url);
    }

    if (addr) status("");
    refresh();
  }

  function status(msg, isError) {
    var el = $("status");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "status" + (msg ? " on" : "") + (isError ? " err" : "");
  }

  // ── actions ──────────────────────────────────────────────────────────
  function guard() {
    if (!CONFIG.vault) {
      status("Not deployed yet — this is a preview of the live dashboard.", true);
      return false;
    }
    if (!account) {
      status("Connect a wallet to sign. Looking up an address needs no connection.", true);
      return false;
    }
    return true;
  }

  function tx(promise, pending, done) {
    status(pending);
    return promise
      .then(function (hash) {
        status(done + " · " + hash.slice(0, 10) + "…");
        return new Promise(function (res) {
          setTimeout(res, 4000);
        }).then(refresh);
      })
      .catch(function (e) {
        status(e.message || String(e), true);
      });
  }

  function connect() {
    if (!eth) {
      status("No wallet found. Install Rabby or MetaMask.", true);
      return;
    }
    eth
      .request({ method: "eth_requestAccounts" })
      .then(function (accs) {
        account = accs[0];
        $("btnConnect").textContent = short(account);
        document.body.classList.add("connected");
        status("");
        view(account); // connecting switches the panel to your own wallet
      })
      .catch(function (e) {
        status(e.message || String(e), true);
      });
  }

  // ── wiring ───────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", function () {
    if (!CONFIG.vault) document.body.classList.add("preview");
    set("chainName", CONFIG.chainName);
    [...document.querySelectorAll(".loot-sym")].forEach(function (el) {
      el.textContent = CONFIG.lootSymbol;
    });

    $("btnConnect").addEventListener("click", connect);

    // ── look up any address, no wallet needed ──
    var addrInput = $("addrInput");
    $("btnCheck").addEventListener("click", function () {
      view(addrInput.value.trim());
    });
    addrInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") view(addrInput.value.trim());
    });
    $("btnClearAddr").addEventListener("click", function () {
      view(null);
    });

    // Restore from ?a=0x… first, then from the last address checked here.
    var fromUrl = new URLSearchParams(location.search).get("a");
    var remembered = null;
    try {
      remembered = localStorage.getItem("tuck.lastAddr");
    } catch (e) {
      /* storage unavailable */
    }
    var initial = fromUrl || remembered;
    if (initial && ADDR_RE.test(initial)) view(initial, false);

    $("btnMuster").addEventListener("click", function () {
      if (!guard()) return;
      tx(send(CONFIG.vault, SEL.muster), "Mustering…", "Mustered");
    });

    $("btnClaimWages").addEventListener("click", function () {
      if (!guard()) return;
      tx(send(CONFIG.vault, SEL.claimWages), "Drawing wages…", "Wages paid");
    });

    $("btnRaid").addEventListener("click", function () {
      if (!guard()) return;
      tx(send(CONFIG.vault, SEL.raid), "Leading the raid…", "Raid complete");
    });

    // split loot: quote as you type, approve then split
    var splitInput = $("splitAmount");
    splitInput.addEventListener("input", function () {
      var v = parseFloat(splitInput.value);
      if (!(v > 0)) {
        set("splitQuote", "—");
        return;
      }
      if (!CONFIG.vault) {
        // preview arithmetic against the illustrative strongbox
        var out =
          (v / (Number(PREVIEW.circulating) / 1e18)) * (Number(PREVIEW.strongbox) / 1e18) * 0.9;
        set("splitQuote", nf4.format(out) + " " + CONFIG.lootSymbol + " (after the Sheriff)");
        return;
      }
      var wei = BigInt(Math.floor(v * 1e6)) * 10n ** 12n;
      call(CONFIG.vault, SEL.quoteSplit + padUint(wei))
        .then(function (r) {
          set(
            "splitQuote",
            fmtToken(decUint(r, 0)) + " " + CONFIG.lootSymbol + " (after the Sheriff)"
          );
        })
        .catch(function () {
          set("splitQuote", "—");
        });
    });

    $("btnSplit").addEventListener("click", function () {
      if (!guard()) return;
      var v = parseFloat(splitInput.value);
      if (!(v > 0)) {
        status("Enter an amount first.", true);
        return;
      }
      var wei = BigInt(Math.floor(v * 1e6)) * 10n ** 12n;
      status("Checking approval…");
      call(CONFIG.tuck, SEL.allowance + padAddr(account) + padAddr(CONFIG.vault))
        .then(function (r) {
          if (decUint(r) >= wei) return null;
          return tx(
            send(CONFIG.tuck, SEL.approve + padAddr(CONFIG.vault) + MAX_UINT.slice(2)),
            "Approving TUCK…",
            "Approved"
          );
        })
        .then(function () {
          return tx(
            send(CONFIG.vault, SEL.splitLoot + padUint(wei)),
            "Splitting the loot…",
            "Loot split — your TUCK is locked for good"
          );
        })
        .catch(function (e) {
          status(e.message || String(e), true);
        });
    });

    if (eth) {
      eth.on &&
        eth.on("accountsChanged", function (a) {
          account = a[0] || null;
          location.reload();
        });
    }

    refresh();
    setInterval(refresh, 30000);
  });
})();
