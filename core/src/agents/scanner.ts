import { classifyScript } from "../classify.js";
import { sampleUtxos, type SampleUtxo } from "../data/sample.js";
import type { Agent } from "./types.js";

export interface ScanResult {
  outputs: number;
  totalBtc: number;
  exposedBtc: number;
  exposedShare: number;
  byClass: Record<string, { outputs: number; btc: number }>;
}

/** Classify a set of unspent outputs by quantum exposure. Pure; works on any UTXO source. */
export function scan(utxos: SampleUtxo[]): ScanResult {
  const byClass: ScanResult["byClass"] = {};
  let total = 0;
  let exposed = 0;
  for (const u of utxos) {
    const s = classifyScript(u.script);
    let cls: string;
    if (s.type === "p2pk") cls = "p2pk";
    else if (s.type === "p2tr") cls = "taproot";
    else if (s.type === "p2ms") cls = "bare_multisig";
    else if (s.exposure === "exposed_on_spend") cls = u.addressHasSpent ? "reused" : "hashed_unspent";
    else cls = "other";
    const btc = u.sats / 1e8;
    byClass[cls] ??= { outputs: 0, btc: 0 };
    byClass[cls]!.outputs++;
    byClass[cls]!.btc += btc;
    total += btc;
    if (cls !== "hashed_unspent" && cls !== "other") exposed += btc;
  }
  for (const v of Object.values(byClass)) v.btc = Math.round(v.btc * 1e8) / 1e8;
  return {
    outputs: utxos.length,
    totalBtc: Math.round(total * 1e8) / 1e8,
    exposedBtc: Math.round(exposed * 1e8) / 1e8,
    exposedShare: total ? Math.round((exposed / total) * 1e4) / 1e4 : 0,
    byClass,
  };
}

export const scanner: Agent<ScanResult> = {
  name: "SCANNER",
  role: "Classifies every unspent output by quantum exposure",
  everySeconds: 600, // once per block, roughly
  async run(ctx) {
    // Production: stream `bitcoin-cli dumptxoutset` + a spent-address index. Here: bundled sample.
    const r = scan(sampleUtxos());
    ctx.log(`scanned ${r.outputs} outputs, ${(r.exposedShare * 100).toFixed(1)}% of value exposed (sample set)`);
    return { kind: "scan", sample: true, data: r };
  },
};
