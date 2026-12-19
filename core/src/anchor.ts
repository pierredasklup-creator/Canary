/**
 * Anchor a signed CANARY report on Solana via the SPL Memo program.
 *
 *   npm run anchor -- out/reports/oracle-000001.json            # devnet, real tx
 *   npm run anchor -- out/reports/oracle-000001.json --dry-run  # build + print, send nothing
 *
 * The memo is "CANARY:v1:<AGENT>:<kind>:<seq>:<sha256>". The transaction is
 * signed by the agent's own key (keys/<agent>.json), so on-chain the memo's
 * signer IS the agent: anyone can match signer + hash to the published JSON.
 *
 * Fees: by default each agent pays its own fee. If keys/feepayer.json exists
 * (or FEE_PAYER points to a keypair file), that one wallet pays every fee and
 * the agent key still signs, so on-chain authorship is unchanged. Fund it at
 * https://faucet.solana.com (devnet). The public RPC airdrop is closed.
 *
 * Env: SOLANA_RPC (default devnet), KEY_DIR (default ./keys), FEE_PAYER.
 * Node: if you sit behind an HTTPS proxy, run with NODE_USE_ENV_PROXY=1.
 */
import { existsSync, readFileSync } from "node:fs";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction, TransactionInstruction, clusterApiUrl, sendAndConfirmTransaction } from "@solana/web3.js";
import { loadOrCreateKey, memoFor, verifyReport, type SignedReport } from "./report.js";

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export function buildAnchorTx(report: SignedReport, signer: PublicKey): Transaction {
  const memo = memoFor(report);
  if (Buffer.byteLength(memo) > 566) throw new Error("memo too long");
  return new Transaction().add(
    new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(memo, "utf8") }),
  );
}

export async function anchorReport(report: SignedReport, opts: { dryRun?: boolean; rpc?: string; keyDir?: string } = {}): Promise<string | null> {
  const v = verifyReport(report);
  if (!v.ok) throw new Error(`refusing to anchor: ${v.reason}`);
  const key = loadOrCreateKey(report.body.agent, opts.keyDir ?? process.env.KEY_DIR ?? "keys");
  const kp = Keypair.fromSecretKey(key.secret);
  if (kp.publicKey.toBase58() !== report.signer) throw new Error("this machine does not hold the key that signed the report");
  const keyDir = opts.keyDir ?? process.env.KEY_DIR ?? "keys";
  const payerPath = process.env.FEE_PAYER ?? `${keyDir}/feepayer.json`;
  const payer = existsSync(payerPath) ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(payerPath, "utf8")))) : kp;
  const tx = buildAnchorTx(report, kp.publicKey);
  tx.feePayer = payer.publicKey;
  if (opts.dryRun) {
    console.log(JSON.stringify({ dryRun: true, signer: report.signer, memo: memoFor(report), program: MEMO_PROGRAM_ID.toBase58() }, null, 2));
    return null;
  }
  const conn = new Connection(opts.rpc ?? process.env.SOLANA_RPC ?? clusterApiUrl("devnet"), "confirmed");
  const bal = await conn.getBalance(payer.publicKey);
  if (bal < 0.0001 * LAMPORTS_PER_SOL) {
    throw new Error(`fee wallet ${payer.publicKey.toBase58()} has no SOL. On devnet, get test SOL at https://faucet.solana.com`);
  }
  const signers = payer === kp ? [kp] : [payer, kp];
  return sendAndConfirmTransaction(conn, tx, signers);
}

const isMain = process.argv[1]?.endsWith("anchor.ts") || process.argv[1]?.endsWith("anchor.js");
if (isMain) {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) {
    console.error("usage: npm run anchor -- <report.json> [--dry-run]");
    process.exit(1);
  }
  const report = JSON.parse(readFileSync(file, "utf8")) as SignedReport;
  const sig = await anchorReport(report, { dryRun: rest.includes("--dry-run") });
  if (sig) console.log(`anchored: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
}
