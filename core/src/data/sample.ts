/**
 * SAMPLE data so the agents run anywhere with no node and no API keys.
 * Clearly not live. Replace with real sources (see README "demo vs real").
 */

/** A few real early P2PK outputs (public, famous). Values in BTC. */
export const DORMANT_P2PK = [
  { label: "Block 1 coinbase", height: 1, minedYear: 2009, btc: 50,
    script: "410496b538e853519c726a2c91e61ec11600ae1390813a627c66fb8be7947be63c52da7589379515d4e0a604f8141781e62294721166bf621e73a82cbf2342c858eeac" },
  { label: "Block 2 coinbase", height: 2, minedYear: 2009, btc: 50,
    script: "41047211a824f55b505228e4c3d5194c1fcfaa15a456abdf37f9b9d97a4040afc073dee6c89064984f03385237d92167c13e236446b417ab79a0fcae412ae3316b77ac" },
  { label: "Block 9 coinbase (its key paid Hal Finney in block 170)", height: 9, minedYear: 2009, btc: 50, spentBefore: true,
    script: "410411db93e1dcdb8a016b49840f8c53bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3ac" },
];

export interface SampleUtxo {
  script: string; // hex scriptPubKey
  sats: number;
  height: number;
  /** For hashed types: has this address spent before? (needs a spend index in production) */
  addressHasSpent?: boolean;
}

/** Deterministic pseudo-random sample shaped like the public UTXO-set breakdowns. */
export function sampleUtxos(n = 5000, seed = 7): SampleUtxo[] {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const hexOf = (len: number) => Array.from({ length: len }, () => Math.floor(rnd() * 256).toString(16).padStart(2, "0")).join("");
  const out: SampleUtxo[] = [];
  for (let i = 0; i < n; i++) {
    const r = rnd();
    const sats = Math.floor(rnd() ** 3 * 5e9);
    if (r < 0.04) out.push({ script: `41${"04" + hexOf(64)}ac`, sats: 50e8, height: Math.floor(rnd() * 60000) });
    else if (r < 0.34) out.push({ script: `76a914${hexOf(20)}88ac`, sats, height: 100000 + Math.floor(rnd() * 700000), addressHasSpent: rnd() < 0.35 });
    else if (r < 0.52) out.push({ script: `a914${hexOf(20)}87`, sats, height: 300000 + Math.floor(rnd() * 500000), addressHasSpent: rnd() < 0.3 });
    else if (r < 0.88) out.push({ script: `0014${hexOf(20)}`, sats, height: 480000 + Math.floor(rnd() * 400000), addressHasSpent: rnd() < 0.2 });
    else if (r < 0.93) out.push({ script: `0020${hexOf(32)}`, sats, height: 480000 + Math.floor(rnd() * 400000), addressHasSpent: rnd() < 0.15 });
    else out.push({ script: `5120${hexOf(32)}`, sats: Math.floor(sats / 10), height: 709632 + Math.floor(rnd() * 200000) });
  }
  return out;
}
