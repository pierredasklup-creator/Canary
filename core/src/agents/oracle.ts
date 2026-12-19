import { ESTIMATES, MILESTONES, TIMELINE_VIEWS } from "../data/quantum.js";
import type { Agent } from "./types.js";

export interface QDayEstimate {
  year: number; // central estimate (fractional)
  low: number;
  high: number;
  doublingYears: number;
  bestPhysical: number;
  neededPhysical: number;
  reasoning: string[];
}

const yr = (d: string) => Number(d.slice(0, 4)) + (Number(d.slice(5, 7)) - 1) / 12;

/**
 * Two views, blended:
 *  1. Trend: fit exponential growth to the best machine so far, see when it crosses the latest size estimate.
 *  2. Experts: published timelines.
 * Raw qubit counts flatter progress (error correction is the real wall), so the trend gets a lower weight.
 */
export function estimateQDay(now = new Date()): QDayEstimate {
  // running max of physical qubits = frontier
  const pts: Array<[number, number]> = [];
  let best = 0;
  for (const m of [...MILESTONES].sort((a, b) => yr(a.date) - yr(b.date))) {
    best = Math.max(best, m.physical);
    pts.push([yr(m.date), Math.log2(best)]);
  }
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p[0], 0) / n;
  const my = pts.reduce((a, p) => a + p[1], 0) / n;
  const slope = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  const latest = ESTIMATES[ESTIMATES.length - 1]!;
  const need = latest.physicalQubits;
  const nowY = now.getFullYear() + now.getMonth() / 12;
  const trendYear = nowY + (Math.log2(need) - Math.log2(best)) / slope;
  const expertLikely = TIMELINE_VIEWS.reduce((a, v) => a + v.likely, 0) / TIMELINE_VIEWS.length;
  const expertEarliest = Math.min(...TIMELINE_VIEWS.map((v) => v.earliest));
  // error-correction penalty: headline qubits are noisy; add 3 years to the pure trend
  const trendAdj = trendYear + 3;
  const year = 0.35 * trendAdj + 0.65 * expertLikely;
  const low = Math.max(nowY + 1, Math.min(expertEarliest, trendYear));
  const high = Math.max(...TIMELINE_VIEWS.map((v) => v.likely)) + 6;
  return {
    year: Math.round(year * 10) / 10,
    low: Math.round(low * 10) / 10,
    high: Math.round(high * 10) / 10,
    doublingYears: Math.round((1 / slope) * 100) / 100,
    bestPhysical: best,
    neededPhysical: need,
    reasoning: [
      `Biggest announced machine: ${best.toLocaleString("en-US")} physical qubits. Latest estimate to break one key: under ${need.toLocaleString("en-US")} (${latest.source}).`,
      `Frontier qubit count doubles roughly every ${(1 / slope).toFixed(1)} years; straight-line trend crosses the line around ${trendYear.toFixed(0)}.`,
      `Qubit counts flatter progress: error correction is the real wall, so the trend is pushed back 3 years and weighted 35%.`,
      `Published timelines average ${expertLikely.toFixed(0)}; earliest credible date cited is ${expertEarliest}.`,
    ],
  };
}

export const oracle: Agent<QDayEstimate> = {
  name: "ORACLE",
  role: "Reads the quantum race and keeps the Q-Day clock",
  everySeconds: 6 * 3600,
  async run(ctx) {
    // Production: pull arXiv quant-ph + lab feeds, have an LLM extract claims, a human-reviewed dataset is the source of truth.
    const e = estimateQDay(ctx.now);
    ctx.log(`Q-Day central ${e.year} (band ${e.low}–${e.high})`);
    return { kind: "qday", sample: false, data: e };
  },
};
