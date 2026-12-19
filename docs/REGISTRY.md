# CANARY agent registry and Solana anchoring

## Phase 1: memo-only (ships first, no custom program)

Every agent report is a JSON file:

```json
{ "body": { "v":1, "agent":"ORACLE", "kind":"qday", "seq":12, "createdAt":"…", "sample":false, "data":{…} },
  "sha256": "<hex of canonical JSON of body>",
  "signer": "<agent's Ed25519 public key, base58 = its Solana address>",
  "sig":    "<base58 Ed25519 signature over the sha256 bytes>" }
```

The agent then sends one Solana transaction with a single SPL Memo instruction
(`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`), **signed by the agent's own key**:

```
CANARY:v1:<AGENT>:<kind>:<seq>:<sha256>
```

**The registry is a signed text file.** `registry.json` lists each agent name → public key,
and the project multisig anchors its hash with a memo `CANARY:registry:v<N>:<sha256>`.
Rotating a key = publish a new registry version and anchor it.

**How anyone verifies a warning:**
1. Download the report JSON from the site or repo.
2. Recompute SHA-256 of the canonical body (sorted keys, no whitespace). It must equal `sha256`.
3. Find the memo transaction on Solana and check that the memo text holds that hash.
4. Check that the transaction's signer matches the agent's key in the latest anchored `registry.json`.
5. The block time of that transaction is when the warning was made, and it can't be backdated.

**What memo-only can't do:** it can't stop an agent skipping a report, and the registry
lives off chain. A watcher can still spot a gap, because sequence numbers must run with no holes.

Cost: about 5,000 lamports per report (~$0.001). Five agents at their default schedules come to about 1,150 memos a day: roughly $1–2 a day at today's fees. SENTINEL could anchor only level changes plus an hourly heartbeat to cut that by 10x.

## Phase 2: on-chain registry program (`programs/canary-registry`)

An Anchor program that adds:

| Account | Seeds | Holds |
|---|---|---|
| `Registry` | `["registry"]` | authority (multisig → DAO), agent count |
| `AgentRecord` | `["agent", NAME]` | signer key, `seq`, `last_hash`, active flag |

Instructions: `init_registry`, `register_agent`, `rotate_signer`, `set_active` (authority only),
and `record_report(seq, kind, report_hash, prev_hash)`, which must be signed by the agent's key,
use exactly `seq = last + 1` and carry `prev_hash = last_hash`. That makes the reports a **hash chain**:
no report can be skipped, reordered or inserted later without breaking it on chain.

Status: `cargo check` passes. It hasn't been built for SBF, deployed, tested on chain or audited.
Program ID in `lib.rs` is a placeholder keypair. Generate a real one with `anchor keys sync`.
