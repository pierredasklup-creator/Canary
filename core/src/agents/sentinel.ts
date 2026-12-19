import { DORMANT_P2PK } from "../data/sample.js";
import { scriptStats } from "../esplora.js";
import type { Agent } from "./types.js";

export type AlertLevel = "GREEN" | "AMBER" | "RED";

export interface Movement {
  label: string;
  btc: number;
  minedYear: number;
  movedAt: string;
}

/**
 * The canary rule. Old exposed coins moving alone is normal-ish (owners wake up).
 * Many of them moving together, fast, is what a quantum thief would look like.
 */
export function alertLevel(moves: Movement[], now: Date, windowHours = 24): { level: AlertLevel; count: number; btc: number } {
  const since = now.getTime() - windowHours * 3600_000;
  const recent = moves.filter((m) => Date.parse(m.movedAt) >= since && now.getFullYear() - m.minedYear >= 15);
  const btc = recent.reduce((a, m) => a + m.btc, 0);
  const level: AlertLevel = recent.length >= 10 || btc >= 5000 ? "RED" : recent.length >= 3 || btc >= 500 ? "AMBER" : "GREEN";
  return { level, count: recent.length, btc };
}

export interface SentinelResult {
  level: AlertLevel;
  watched: number;
  moved24h: number;
  movedBtc24h: number;
  checks: Array<{ label: string; btc: number; spentOutputs: number | null }>;
}

export const sentinel: Agent<SentinelResult> = {
  name: "SENTINEL",
  role: "Watches dormant Satoshi-era coins; raises the alert level",
  everySeconds: 120,
  async run(ctx) {
    const checks: SentinelResult["checks"] = [];
    const moves: Movement[] = [];
    let live = false;
    for (const w of DORMANT_P2PK) {
      let spent: number | null = null;
      if (ctx.live) {
        try {
          spent = (await scriptStats(w.script)).spent_txo_count;
          live = true;
        } catch (e) {
          ctx.log(`live check failed for ${w.label}: ${(e as Error).message}`);
        }
      }
      checks.push({ label: w.label, btc: w.btc, spentOutputs: spent });
      // A spend we did not already know about = the canary twitching.
      if (spent !== null && spent > 0 && !w.spentBefore) moves.push({ label: w.label, btc: w.btc, minedYear: w.minedYear, movedAt: ctx.now.toISOString() });
    }
    const a = alertLevel(moves, ctx.now);
    ctx.log(`watching ${checks.length} dormant outputs, ${a.count} moved, alert ${a.level}`);
    return { kind: "alert", sample: !live, data: { level: a.level, watched: checks.length, moved24h: a.count, movedBtc24h: a.btc, checks } };
  },
};
