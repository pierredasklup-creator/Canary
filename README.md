# CANARY: the quantum early-warning system for Bitcoin

> A swarm of AI agents watches Bitcoin and the quantum race 24/7, tells you if your coins
> are exposed to a future quantum computer, and sounds the alarm the moment something moves.

**Live:** https://canary-quantum.vercel.app · every push to `main` deploys automatically (Vercel project `canary-quantum`).

**CANARY never asks for keys or seed phrases.** It is watch-only, gives warnings and
education, and is not financial advice. The Q-Day clock is an estimate, not a prophecy.

---

## What it is, in one minute

A big enough quantum computer could work out a Bitcoin private key from its **public key**.
Most coins only show a *hash* of the key, which is safe, until the owner spends from that address. Some coins
show the key in the open:

- **Satoshi-era coins (P2PK)** paid straight to a key in 2009–10, about 1.7M BTC.
- **Reused addresses**: you spent from it once (which printed the key) and coins are still there.
- **Taproot (bc1p)** addresses show the key by design.

Project Eleven's May 2026 estimate is **about 6.9M BTC** in exposed outputs (roughly a third of supply).
Older estimates: Deloitte ~4M. These are estimates; the site cites them as such.

CANARY is five agents, each with its own signing key:

| Agent | Job | Real today? |
|---|---|---|
| **SCANNER** | Classifies every unspent output by exposure, keeps the exposed-BTC total | Classifier is real and tested. Runs on a **sample** UTXO set until you connect a Bitcoin node. |
| **SENTINEL** | Watches dormant Satoshi-era coins, sets GREEN/AMBER/RED | **Real**: reads live chain data from mempool.space for watched early outputs. Watch list is small (3) until SCANNER feeds it the full P2PK set. |
| **ORACLE** | Keeps the Q-Day clock from qubit milestones + published estimates | Real formula over a **hand-curated dataset** (`core/src/data/quantum.ts`). Paper/news reading by an LLM is not built yet. |
| **GUARDIAN** | Watches addresses people submit | **Real** lookups via mempool.space. No user accounts/database yet. |
| **HERALD** | Daily briefing, alerts | Composes the briefing. Sends to Telegram if you set `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`. X/email not built. |

Every report is JSON, SHA-256 hashed, signed by the agent's Ed25519 key (which is also a Solana wallet),
and can be stamped on Solana with a Memo transaction. See `docs/REGISTRY.md`.

## What's in the box

```
canary/
├── site/src/index.html      the website (Matrix style, scroll-driven intro film)
├── site/src/agents.html     agent network page: network map, message bus, conversations,
│                            registry, in-browser Ed25519 verifier, anchor ledger
├── site/src/data/reports.json  five real signed reports the agents page verifies
├── site/dist/               built site (classifier + reports inlined). Deploy this.
├── core/                    TypeScript: classifier, agents, runtime, Solana anchoring, tests
│   ├── src/classify.ts      address + script exposure classifier (also runs in the browser)
│   ├── src/agents/*.ts      the five agents
│   ├── src/runtime.ts       scheduler that runs the agents and writes signed reports
│   ├── src/anchor.ts        writes a report hash to Solana (devnet) via the Memo program
│   └── test/                35 tests
├── programs/canary-registry Anchor program for the on-chain agent registry (Phase 2)
└── docs/REGISTRY.md         memo-based design + how anyone verifies a warning
```

## Demo vs real, on the website

| Website part | Status |
|---|---|
| **Check your address** | **Real.** Format and checksum checked in the browser; history from mempool.space. If that lookup is blocked (e.g. inside the preview), it falls back to a format-only verdict and says so. |
| Q-Day clock | Real ORACLE output from 18 Dec 2026, **hard-coded** in the page. Re-run ORACLE and update `Q` in the page when the dataset changes. |
| Alert level | Shows GREEN from the last SENTINEL run. Hard-coded for now. |
| Exposed BTC counter | Published estimate (6.9M) with **simulated** drift. Labelled on the page. |
| Agent terminal | **Simulated** log stream. Labelled. |
| Canary board | Real block dates; "Patoshi" and P2PK totals are researchers' approximations. Labelled. |
| Quantum race chart | Curated public milestones and estimates, sources in the footer. |
| Anchored reports table | Hashes and signer keys are **real** runtime output; Solana tx signatures are **placeholders**. |
| **Agent network page** (`agents.html`) | Network traffic, bus messages and conversations are **simulated** and labelled. Registry keys are **real**. The "Verify" section checks the five **real** signed reports with Ed25519 in the browser, and the tamper button really breaks the check. |
| $CANARY tokenomics | **Proposed design**, token not launched. |

## Run it yourself

You need Node.js 20+.

```bash
cd core
npm install
npm test                        # 35 tests
npm run agents:once             # run all five agents once on sample data → core/out/reports/
npm run agents:once -- --live   # same, using live mempool.space data where supported
npm run agents                  # run forever on each agent's schedule
npm run check -- bc1q...        # plain-English verdict for one address in the terminal
npm run bundle:site             # rebuild site/dist/index.html after editing site/src
```

**Anchor a report on Solana devnet:**

```bash
npm run anchor -- out/reports/oracle-000001.json --dry-run   # shows the memo, sends nothing
npm run anchor -- out/reports/oracle-000001.json             # real devnet tx
npm run agents:once -- --anchor                              # anchor every report as it's made
```

Fees: Solana's public devnet airdrop is closed, so get test SOL at https://faucet.solana.com.
Put one funded wallet at `core/keys/feepayer.json` and it pays every agent's fees; each agent's
key still signs its own memo. Behind a corporate/HTTPS proxy, run Node with `NODE_USE_ENV_PROXY=1`.

Agent keys are created in `core/keys/*.json` (Solana CLI format). **Back them up and never commit them.**
They're already in `.gitignore`.

## Launch checklist

**Before anyone sees it**
- [ ] Pick the official domain and handles; list them on the site so people can spot fakes.
- [ ] Re-check every number and source in the footer and `core/src/data/quantum.ts` against the originals.
- [ ] Replace placeholder tx signatures: run `npm run agents:once -- --anchor` on devnet and paste real ones.
- [ ] Wire the Q-Day clock and alert level to a `latest.json` the runtime publishes, instead of hard-coded values.
- [ ] Lawyer review: token design, "not financial advice", privacy note (addresses go to mempool.space).

**Make the agents real**
- [ ] Host the runtime (a small VPS or Fly/Railway): `npm run agents -- --live --anchor`.
- [ ] Run a Bitcoin Core node plus an indexer so SCANNER scans the full UTXO set and builds the spent-address index.
- [ ] Feed SENTINEL the full early-P2PK list from SCANNER (~22k outputs), not 3.
- [ ] Add ORACLE's reader: arXiv quant-ph + lab blogs → LLM extracts claims → human approves → dataset.
- [ ] HERALD: Telegram bot (env vars), X API, email provider.
- [ ] GUARDIAN: a small database of watched addresses and contact channels (store hashes where possible).
- [ ] Put agent keys in a secrets manager; fund mainnet agent wallets with a little SOL.

**Solana**
- [ ] Anchor on devnet for 2+ weeks; publish a verify-a-report page.
- [ ] Build the registry program for SBF (`anchor build`), test, **audit**, deploy with a multisig authority.
- [ ] Token: only after the free product works. Fair launch, vesting contracts, LP lock, published addresses.

**Every day after launch**
- [ ] Repeat "we never ask for your seed phrase" in every post. Report impersonators.

## Known limits (honest list)

- Address lookups can't see Satoshi-era P2PK coins under a "1…" address, so CANARY keeps a known-list for famous early keys.
- Reuse detection is per address. Wallets that share keys across address types aren't linked.
- The Q-Day estimate blends a qubit-count trend with published timelines; raw counts overstate progress.
- Devnet anchoring reaches the RPC, but no transaction has gone out yet: the fee wallet needs test SOL from faucet.solana.com. The transaction builder is unit-tested.
- The Anchor program passes `cargo check` but hasn't been built for SBF, deployed, or audited.
