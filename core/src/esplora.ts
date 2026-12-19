/** Minimal client for the public Esplora API (mempool.space / blockstream.info). Watch-only: reads public chain data. */
import type { AddressStats, EsploraTx } from "./classify.js";

export const DEFAULT_API = process.env.ESPLORA_API ?? "https://mempool.space/api";

async function get<T>(url: string, timeoutMs = 10_000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${url}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

interface AddrResp {
  chain_stats: AddressStats;
  mempool_stats: AddressStats;
}

const add = (a: AddressStats, b: AddressStats): AddressStats => ({
  funded_txo_count: a.funded_txo_count + b.funded_txo_count,
  funded_txo_sum: a.funded_txo_sum + b.funded_txo_sum,
  spent_txo_count: a.spent_txo_count + b.spent_txo_count,
  spent_txo_sum: a.spent_txo_sum + b.spent_txo_sum,
});

export async function addressStats(address: string, api = DEFAULT_API): Promise<AddressStats> {
  const r = await get<AddrResp>(`${api}/address/${encodeURIComponent(address)}`);
  return add(r.chain_stats, r.mempool_stats);
}

export async function addressTxs(address: string, api = DEFAULT_API): Promise<EsploraTx[]> {
  return get<EsploraTx[]>(`${api}/address/${encodeURIComponent(address)}/txs`);
}

/**
 * Stats for any output script, by Esplora's scripthash (plain sha256 of the
 * script, NOT byte-reversed like Electrum's). This is how we watch Satoshi-era
 * P2PK outputs, which have no address of their own.
 */
export async function scriptStats(scriptHex: string, api = DEFAULT_API): Promise<AddressStats> {
  const { createHash } = await import("node:crypto");
  const h = createHash("sha256").update(Buffer.from(scriptHex, "hex")).digest("hex");
  const r = await get<AddrResp>(`${api}/scripthash/${h}`);
  return add(r.chain_stats, r.mempool_stats);
}

export async function tipHeight(api = DEFAULT_API): Promise<number> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10_000);
  try {
    const r = await fetch(`${api}/blocks/tip/height`, { signal: ctl.signal });
    return Number(await r.text());
  } finally {
    clearTimeout(t);
  }
}
