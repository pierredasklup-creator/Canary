/**
 * Signed agent reports.
 *
 * Every agent output is a JSON envelope. We canonicalise it (sorted keys, no
 * whitespace), hash it with SHA-256, and sign the hash with the agent's
 * Ed25519 key. Ed25519 is the same curve Solana uses, so an agent's report key
 * can also be its Solana wallet, and the anchor memo can be checked against it.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type AgentName = "SCANNER" | "SENTINEL" | "ORACLE" | "GUARDIAN" | "HERALD";

export interface ReportBody<T = unknown> {
  v: 1;
  agent: AgentName;
  kind: string;
  seq: number;
  createdAt: string; // ISO-8601 UTC
  /** true when the data was produced from bundled sample data, not live feeds. */
  sample: boolean;
  data: T;
}

export interface SignedReport<T = unknown> {
  body: ReportBody<T>;
  sha256: string; // hex of canonical(body)
  signer: string; // base58 Ed25519 public key (Solana address format)
  sig: string; // base58 Ed25519 signature over the sha256 bytes
}

export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

export const sha256Hex = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");

/* base58 (Bitcoin alphabet, as used by Solana) */
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58encode(buf: Uint8Array): string {
  let n = BigInt("0x" + (Buffer.from(buf).toString("hex") || "0"));
  let out = "";
  while (n > 0n) {
    out = A[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of buf) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}
export function b58decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = A.indexOf(c);
    if (i < 0) throw new Error("bad base58");
    n = n * 58n + BigInt(i);
  }
  let h = n.toString(16);
  if (h.length % 2) h = "0" + h;
  const body = n === 0n ? [] : [...Buffer.from(h, "hex")];
  const lead = s.match(/^1*/)![0].length;
  return Uint8Array.from([...new Array(lead).fill(0), ...body]);
}

/* Ed25519 helpers with raw 32-byte keys (Solana-compatible) */
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export interface AgentKey {
  agent: AgentName;
  secret: Uint8Array; // 64 bytes: seed || pubkey (Solana keypair file layout)
  publicKey: string; // base58
}

export function keyFromSecret(agent: AgentName, secret: Uint8Array): AgentKey {
  const seed = secret.slice(0, 32);
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
  const pub = createPublicKey(priv).export({ format: "der", type: "spki" }).subarray(SPKI_PREFIX.length);
  return { agent, secret: Uint8Array.from([...seed, ...pub]), publicKey: b58encode(pub) };
}

export function generateAgentKey(agent: AgentName): AgentKey {
  const { privateKey } = generateKeyPairSync("ed25519");
  const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(PKCS8_PREFIX.length);
  return keyFromSecret(agent, seed);
}

/** Load ./keys/<agent>.json (Solana CLI keypair format) or create it. */
export function loadOrCreateKey(agent: AgentName, dir: string): AgentKey {
  const path = `${dir}/${agent.toLowerCase()}.json`;
  if (existsSync(path)) return keyFromSecret(agent, Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
  const k = generateAgentKey(agent);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(Array.from(k.secret)), { mode: 0o600 });
  return k;
}

function privKey(k: AgentKey): KeyObject {
  return createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, Buffer.from(k.secret.slice(0, 32))]), format: "der", type: "pkcs8" });
}

export function signReport<T>(key: AgentKey, body: ReportBody<T>): SignedReport<T> {
  if (body.agent !== key.agent) throw new Error(`key for ${key.agent} cannot sign for ${body.agent}`);
  const digest = sha256Hex(canonical(body));
  const sig = sign(null, Buffer.from(digest, "hex"), privKey(key));
  return { body, sha256: digest, signer: key.publicKey, sig: b58encode(sig) };
}

export function verifyReport(r: SignedReport): { ok: boolean; reason?: string } {
  const digest = sha256Hex(canonical(r.body));
  if (digest !== r.sha256) return { ok: false, reason: "hash mismatch: body was changed" };
  const pub = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(b58decode(r.signer))]), format: "der", type: "spki" });
  const ok = verify(null, Buffer.from(digest, "hex"), pub, Buffer.from(b58decode(r.sig)));
  return ok ? { ok } : { ok, reason: "bad signature" };
}

/** The exact string written to the Solana Memo program. Kept under 200 bytes. */
export function memoFor(r: SignedReport): string {
  return `CANARY:v1:${r.body.agent}:${r.body.kind}:${r.body.seq}:${r.sha256}`;
}
