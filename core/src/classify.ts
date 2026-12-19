/**
 * CANARY exposure classifier.
 *
 * Pure functions, no network, no Node-only APIs: the same file is bundled into
 * the website so the browser and the agents give identical verdicts.
 *
 * Background: a quantum computer running Shor's algorithm could derive a private
 * key from a PUBLIC key. Bitcoin addresses of the "hash" kind (P2PKH, P2WPKH,
 * P2SH, P2WSH) only show a hash of the key until coins are spent from them.
 * Spending reveals the key (or script) on chain. P2PK outputs and Taproot (P2TR)
 * outputs show a key from the moment they are created.
 */
import { sha256 } from "@noble/hashes/sha256";
import { ripemd160 } from "@noble/hashes/ripemd160";

export type Network = "mainnet" | "testnet" | "regtest";

export type AddressType =
  | "p2pkh" // 1...
  | "p2sh" // 3...
  | "p2wpkh" // bc1q... (20-byte program)
  | "p2wsh" // bc1q... (32-byte program)
  | "p2tr" // bc1p...
  | "witness_unknown"
  | "invalid";

export type ScriptType =
  | "p2pk"
  | "p2pkh"
  | "p2sh"
  | "p2wpkh"
  | "p2wsh"
  | "p2tr"
  | "p2ms" // bare multisig: keys in the open
  | "op_return"
  | "unknown";

export type Exposure =
  | "exposed" // public key is visible on chain right now
  | "exposed_on_spend" // hashed: key becomes visible the moment you spend
  | "unknown";

export interface AddressInfo {
  input: string;
  valid: boolean;
  type: AddressType;
  network: Network | null;
  /** What a hashed address hides until spent; what Taproot shows at once. */
  baseExposure: Exposure;
  label: string;
  error?: string;
  /** Witness program (hex) for segwit addresses, hash160 for base58. */
  payloadHex?: string;
}

/* ------------------------------------------------------------------ */
/* base58check                                                          */
/* ------------------------------------------------------------------ */

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Decode(s: string): Uint8Array | null {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const c of s) {
    if (c !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

function base58CheckDecode(s: string): Uint8Array | null {
  const raw = base58Decode(s);
  if (!raw || raw.length < 5) return null;
  const body = raw.slice(0, -4);
  const sum = sha256(sha256(body)).slice(0, 4);
  for (let i = 0; i < 4; i++) if (sum[i] !== raw[raw.length - 4 + i]) return null;
  return body;
}

export function base58Encode(buf: Uint8Array): string {
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of buf) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

/**
 * The legacy "1..." address of a public key. Satoshi-era P2PK coins are often
 * *shown* under this address by explorers and wallets, although on chain they
 * pay the key itself.
 */
export function p2pkhAddressOfPubkey(pubkeyHex: string, version = 0x00): string {
  const body = Uint8Array.from([version, ...ripemd160(sha256(fromHex(pubkeyHex)))]);
  const sum = sha256(sha256(body)).slice(0, 4);
  return base58Encode(Uint8Array.from([...body, ...sum]));
}

/**
 * Famous early addresses whose coins were paid straight to the public key (P2PK).
 * Address lookups miss those P2PK outputs, so the address can look unspent and
 * "safe". Extend this list from SCANNER's P2PK scan before launch.
 */
export const KNOWN_P2PK_ADDRESSES = new Set([
  "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", // genesis block
  "12c6DSiU4Rq3P4ZxziKxzrL5LmMBrzjrJX", // block 1
  "1HLoD9E4SDFFPDiYfNYnkBLQ85Y51J3Zb1", // block 2
  "12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S", // block 9
]);

/* ------------------------------------------------------------------ */
/* bech32 / bech32m (BIP-173, BIP-350)                                  */
/* ------------------------------------------------------------------ */

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_CONST = 1;
const BECH32M_CONST = 0x2bc830a3;

function polymod(values: number[]): number {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i]!;
  }
  return chk >>> 0;
}

function hrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (const c of hrp) out.push(c.charCodeAt(0) >> 5);
  out.push(0);
  for (const c of hrp) out.push(c.charCodeAt(0) & 31);
  return out;
}

function convertBits(data: number[], from: number, to: number, pad: boolean): number[] | null {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (const v of data) {
    if (v < 0 || v >> from) return null;
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || (acc << (to - bits)) & maxv) {
    return null;
  }
  return out;
}

interface SegwitDecoded {
  hrp: string;
  version: number;
  program: Uint8Array;
}

export function decodeSegwit(addr: string): SegwitDecoded | null {
  if (addr !== addr.toLowerCase() && addr !== addr.toUpperCase()) return null;
  const s = addr.toLowerCase();
  const pos = s.lastIndexOf("1");
  if (pos < 1 || pos + 7 > s.length || s.length > 90) return null;
  const hrp = s.slice(0, pos);
  const data: number[] = [];
  for (const c of s.slice(pos + 1)) {
    const d = CHARSET.indexOf(c);
    if (d < 0) return null;
    data.push(d);
  }
  const check = polymod([...hrpExpand(hrp), ...data]);
  const version = data[0]!;
  const expected = version === 0 ? BECH32_CONST : BECH32M_CONST;
  if (check !== expected) return null;
  const prog = convertBits(data.slice(1, -6), 5, 8, false);
  if (!prog || prog.length < 2 || prog.length > 40 || version > 16) return null;
  if (version === 0 && prog.length !== 20 && prog.length !== 32) return null;
  return { hrp, version, program: Uint8Array.from(prog) };
}

/* ------------------------------------------------------------------ */
/* Address classification                                               */
/* ------------------------------------------------------------------ */

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

const LABELS: Record<AddressType, string> = {
  p2pkh: "Legacy (P2PKH)",
  p2sh: "Script hash (P2SH)",
  p2wpkh: "Native SegWit (P2WPKH)",
  p2wsh: "SegWit script (P2WSH)",
  p2tr: "Taproot (P2TR)",
  witness_unknown: "Future SegWit version",
  invalid: "Not a valid Bitcoin address",
};

function info(input: string, type: AddressType, network: Network | null, payload?: Uint8Array, error?: string): AddressInfo {
  const baseExposure: Exposure =
    type === "p2tr" ? "exposed" : type === "invalid" || type === "witness_unknown" ? "unknown" : "exposed_on_spend";
  return {
    input,
    valid: type !== "invalid",
    type,
    network,
    baseExposure,
    label: LABELS[type],
    ...(payload ? { payloadHex: hex(payload) } : {}),
    ...(error ? { error } : {}),
  };
}

const HRP_NET: Record<string, Network> = { bc: "mainnet", tb: "testnet", bcrt: "regtest" };

/** Classify an address string by its format and checksum. Never touches the network. */
export function classifyAddress(raw: string): AddressInfo {
  const input = (raw ?? "").trim();
  if (!input) return info(input, "invalid", null, undefined, "Empty input");

  // Guard: people paste things they must never paste.
  if (looksLikeSecret(input)) {
    return info(input, "invalid", null, undefined, "This looks like a private key or seed phrase. Never paste it anywhere. CANARY only needs an address.");
  }

  const lower = input.toLowerCase();
  const hrp = lower.slice(0, lower.lastIndexOf("1"));
  if (HRP_NET[hrp]) {
    const d = decodeSegwit(input);
    if (!d) return info(input, "invalid", HRP_NET[hrp]!, undefined, "Bad bech32 checksum or length");
    const net = HRP_NET[d.hrp]!;
    if (d.version === 0) return info(input, d.program.length === 20 ? "p2wpkh" : "p2wsh", net, d.program);
    if (d.version === 1 && d.program.length === 32) return info(input, "p2tr", net, d.program);
    return info(input, "witness_unknown", net, d.program);
  }

  const body = base58CheckDecode(input);
  if (!body || body.length !== 21) return info(input, "invalid", null, undefined, "Unrecognised format or bad checksum");
  const v = body[0];
  const h = body.slice(1);
  if (v === 0x00) return info(input, "p2pkh", "mainnet", h);
  if (v === 0x05) return info(input, "p2sh", "mainnet", h);
  if (v === 0x6f) return info(input, "p2pkh", "testnet", h);
  if (v === 0xc4) return info(input, "p2sh", "testnet", h);
  return info(input, "invalid", null, undefined, "Unknown version byte");
}

/** Heuristic: WIF/xprv keys or 12+ word phrases. Used only to warn, never stored. */
export function looksLikeSecret(s: string): boolean {
  const t = s.trim();
  if (/^(xprv|yprv|zprv|tprv)[1-9A-HJ-NP-Za-km-z]{100,}$/.test(t)) return true;
  if (/^[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(t)) return true; // WIF
  if (/^[0-9a-fA-F]{64}$/.test(t)) return true; // raw 32-byte hex key
  const words = t.split(/\s+/);
  if (words.length >= 12 && words.every((w) => /^[a-z]{3,8}$/.test(w))) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* scriptPubKey classification                                          */
/* ------------------------------------------------------------------ */

export interface ScriptInfo {
  type: ScriptType;
  exposure: Exposure;
  /** Public keys visible directly in the output script, if any. */
  pubkeys: string[];
}

const isPubkey = (h: string) =>
  (h.length === 66 && /^0[23]/.test(h)) || (h.length === 130 && h.startsWith("04"));

/** Classify a hex scriptPubKey. Detects P2PK (Satoshi-era) and bare multisig, where keys sit in the open. */
export function classifyScript(scriptHex: string): ScriptInfo {
  const s = scriptHex.toLowerCase().replace(/\s+/g, "");
  // P2PK: <push 33|65> <pubkey> OP_CHECKSIG
  if (/^21[0-9a-f]{66}ac$/.test(s) || /^41[0-9a-f]{130}ac$/.test(s)) {
    const key = s.slice(2, -2);
    if (isPubkey(key)) return { type: "p2pk", exposure: "exposed", pubkeys: [key] };
  }
  if (/^76a914[0-9a-f]{40}88ac$/.test(s)) return { type: "p2pkh", exposure: "exposed_on_spend", pubkeys: [] };
  if (/^a914[0-9a-f]{40}87$/.test(s)) return { type: "p2sh", exposure: "exposed_on_spend", pubkeys: [] };
  if (/^0014[0-9a-f]{40}$/.test(s)) return { type: "p2wpkh", exposure: "exposed_on_spend", pubkeys: [] };
  if (/^0020[0-9a-f]{64}$/.test(s)) return { type: "p2wsh", exposure: "exposed_on_spend", pubkeys: [] };
  if (/^5120[0-9a-f]{64}$/.test(s)) return { type: "p2tr", exposure: "exposed", pubkeys: [s.slice(4)] };
  if (s.startsWith("6a")) return { type: "op_return", exposure: "unknown", pubkeys: [] };
  // Bare multisig: OP_m <keys...> OP_n OP_CHECKMULTISIG
  const ms = parseBareMultisig(s);
  if (ms) return { type: "p2ms", exposure: "exposed", pubkeys: ms };
  return { type: "unknown", exposure: "unknown", pubkeys: [] };
}

function parseBareMultisig(s: string): string[] | null {
  if (!s.endsWith("ae")) return null;
  const m = parseInt(s.slice(0, 2), 16);
  if (m < 0x51 || m > 0x60) return null;
  let i = 2;
  const keys: string[] = [];
  while (i < s.length - 4) {
    const len = parseInt(s.slice(i, i + 2), 16);
    if (len !== 33 && len !== 65) return null;
    keys.push(s.slice(i + 2, i + 2 + len * 2));
    i += 2 + len * 2;
  }
  const n = parseInt(s.slice(i, i + 2), 16) - 0x50;
  if (n !== keys.length || i + 4 !== s.length || !keys.every(isPubkey)) return null;
  return keys;
}

/* ------------------------------------------------------------------ */
/* History: reuse / spent detection (Esplora / mempool.space shape)     */
/* ------------------------------------------------------------------ */

export interface EsploraTx {
  txid: string;
  status?: { confirmed: boolean; block_height?: number; block_time?: number };
  vin: Array<{ prevout?: { scriptpubkey?: string; scriptpubkey_address?: string; value?: number } | null; witness?: string[]; scriptsig?: string }>;
  vout: Array<{ scriptpubkey?: string; scriptpubkey_address?: string; value?: number }>;
}

export interface AddressStats {
  funded_txo_count: number;
  funded_txo_sum: number;
  spent_txo_count: number;
  spent_txo_sum: number;
}

export interface HistorySummary {
  received: number; // number of outputs paid to the address
  spent: number; // number of outputs spent from it
  balanceSats: number;
  /** Address has spent at least once: the key (or script) is now public. */
  keyRevealed: boolean;
  /** Spent once and was paid again afterwards, or holds coins after a spend. */
  reused: boolean;
  firstSpendTxid?: string;
  revealedPubkey?: string;
}

/** Summarise from Esplora address stats (chain_stats + mempool_stats added together). */
export function summariseStats(stats: AddressStats): HistorySummary {
  const balance = stats.funded_txo_sum - stats.spent_txo_sum;
  return {
    received: stats.funded_txo_count,
    spent: stats.spent_txo_count,
    balanceSats: balance,
    keyRevealed: stats.spent_txo_count > 0,
    reused: stats.spent_txo_count > 0 && (balance > 0 || stats.funded_txo_count > stats.spent_txo_count),
  };
}

/** Walk a tx history to find spends from the address and the key they revealed. */
export function summariseHistory(address: string, txs: EsploraTx[]): HistorySummary {
  let received = 0;
  let spent = 0;
  let funded = 0;
  let spentSum = 0;
  let firstSpend: EsploraTx | undefined;
  let revealed: string | undefined;
  // Esplora returns newest first; walk oldest first so "first spend" is literal.
  const ordered = [...txs].sort((a, b) => (a.status?.block_height ?? Infinity) - (b.status?.block_height ?? Infinity));
  let paidAfterSpend = false;
  for (const tx of ordered) {
    for (const vin of tx.vin) {
      if (vin.prevout?.scriptpubkey_address === address) {
        spent++;
        spentSum += vin.prevout.value ?? 0;
        if (!firstSpend) {
          firstSpend = tx;
          revealed = extractPubkey(vin);
        }
      }
    }
    for (const o of tx.vout) {
      if (o.scriptpubkey_address === address) {
        received++;
        funded += o.value ?? 0;
        if (firstSpend && tx !== firstSpend) paidAfterSpend = true;
      }
    }
  }
  const balance = funded - spentSum;
  return {
    received,
    spent,
    balanceSats: balance,
    keyRevealed: spent > 0,
    reused: spent > 0 && (paidAfterSpend || balance > 0),
    ...(firstSpend ? { firstSpendTxid: firstSpend.txid } : {}),
    ...(revealed ? { revealedPubkey: revealed } : {}),
  };
}

/** Pull the public key out of a P2PKH scriptSig or a P2WPKH witness. */
export function extractPubkey(vin: EsploraTx["vin"][number]): string | undefined {
  const w = vin.witness;
  if (w && w.length === 2 && isPubkey(w[1]!)) return w[1];
  const ss = vin.scriptsig?.toLowerCase();
  if (ss) {
    // <sig push> <pubkey push>: read the last push
    let i = 0;
    let last: string | undefined;
    while (i < ss.length) {
      const len = parseInt(ss.slice(i, i + 2), 16);
      if (!(len > 0 && len < 0x4c)) break;
      last = ss.slice(i + 2, i + 2 + len * 2);
      i += 2 + len * 2;
    }
    if (last && isPubkey(last)) return last;
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Verdict: plain English                                               */
/* ------------------------------------------------------------------ */

export type RiskLevel = "safe_for_now" | "watch" | "exposed" | "critical" | "invalid";

export interface Verdict {
  level: RiskLevel;
  headline: string;
  why: string;
  actions: string[];
  address: AddressInfo;
  history?: HistorySummary;
}

const MOVE = "Move the coins to a brand-new address from your wallet that has never sent anything.";
const NO_REUSE = "Never reuse an address: let your wallet give you a fresh one every time you receive.";
const NO_SEED = "Nobody needs your seed phrase to do this. Anyone who asks for it is trying to rob you.";

export function verdict(address: AddressInfo, history?: HistorySummary): Verdict {
  if (!address.valid) {
    return {
      level: "invalid",
      headline: "That isn't a Bitcoin address we can read.",
      why: address.error ?? "Check for a typo. Addresses start with 1, 3, bc1q or bc1p.",
      actions: ["Copy the address straight from your wallet's Receive screen.", NO_SEED],
      address,
    };
  }
  const holds = history ? history.balanceSats > 0 : undefined;

  if (address.type === "p2tr") {
    return {
      level: holds === false ? "watch" : "exposed",
      headline: holds === false ? "Taproot address, empty right now." : "Exposed by design.",
      why: "Taproot addresses put a public key on the chain the moment they receive coins. Today that is fine. A large enough quantum computer could work backwards from that key to the private key.",
      actions: [
        "No need to panic: no machine can do this today.",
        "For savings you'll hold for years, consider a bc1q address you've never spent from, until a quantum-safe address type exists.",
        "Watch for BIP-360 (P2MR) and follow-up post-quantum proposals; move when your wallet supports them.",
        NO_SEED,
      ],
      address,
      ...(history ? { history } : {}),
    };
  }

  if (address.type === "witness_unknown") {
    return {
      level: "watch",
      headline: "A future address type.",
      why: "This uses a SegWit version CANARY doesn't rate yet. It may be a new quantum-safe type, or something experimental.",
      actions: ["Check with your wallet's documentation what this address type is.", NO_SEED],
      address,
    };
  }

  if (!history) {
    return {
      level: "watch",
      headline: "Hidden for now, if you've never spent from it.",
      why: `${address.label} addresses only show a scrambled fingerprint (a hash) of your key. The key itself appears on chain the first time you send coins from this address. We couldn't check its history, so we can't tell yet.`,
      actions: ["If you have ever sent coins from this address, treat it as exposed.", NO_REUSE, NO_SEED],
      address,
    };
  }

  if (address.type === "p2pkh" && KNOWN_P2PK_ADDRESSES.has(address.input)) {
    return {
      level: "critical",
      headline: "Satoshi-era coins. The key has been public since 2009.",
      why: "Early mining rewards were paid straight to a public key, not to a hash of it. Explorers show them under this address, but the key itself sits on chain in the open. These are the coins a quantum attacker would go for first.",
      actions: ["If these were yours, you'd already know. For everyone else: this is the canary. If coins like these start moving in bulk, take it seriously.", NO_SEED],
      address,
      history,
    };
  }

  if (!history.keyRevealed) {
    return {
      level: "safe_for_now",
      headline: "Safe for now. Your key is still hidden.",
      why: `This address has received coins but never sent any, so only a hash of your key is public. A quantum computer can't do much with a hash.${address.type === "p2pkh" ? " One catch: if it received mining rewards in 2009–2010, those were paid straight to the key, so treat it as exposed." : ""}`,
      actions: [
        "When you spend, send any change to a new address, never back to this one.",
        NO_REUSE,
        "Keep watch: the risk grows if you ever spend from here and leave coins behind.",
      ],
      address,
      history,
    };
  }

  if (holds) {
    return {
      level: "critical",
      headline: "Exposed. Your public key is on chain and coins are still here.",
      why: "You have sent from this address before, which printed your public key on the blockchain forever. Coins still sitting here are the ones a future quantum computer could take.",
      actions: [MOVE, NO_REUSE, "Do it calmly, on your own wallet, at a time of your choosing. There is no emergency today.", NO_SEED],
      address,
      history,
    };
  }

  return {
    level: "exposed",
    headline: "Key exposed, but the address is empty.",
    why: "You've spent from this address, so its public key is public. It holds nothing now, so there's nothing to steal, unless you receive here again.",
    actions: ["Don't receive to this address again. Mark it as used in your wallet.", NO_REUSE, NO_SEED],
    address,
    history,
  };
}
