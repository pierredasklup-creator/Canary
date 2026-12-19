import { existsSync, readFileSync } from "node:fs";
import { classifyAddress, summariseStats, verdict, type RiskLevel } from "../classify.js";
import { addressStats } from "../esplora.js";
import type { Agent } from "./types.js";

export interface WatchEntry {
  address: string;
  /** opaque subscriber id; never a key, never personal data on chain */
  sub: string;
}

export interface GuardianResult {
  checked: number;
  results: Array<{ addressHash: string; type: string; level: RiskLevel; live: boolean }>;
}

const DEMO: WatchEntry[] = [
  { address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", sub: "demo-1" },
  { address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", sub: "demo-2" },
  { address: "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0", sub: "demo-3" },
];

export function loadWatchlist(path = process.env.WATCHLIST ?? "watchlist.json"): WatchEntry[] {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as WatchEntry[]) : DEMO;
}

export const guardian: Agent<GuardianResult> = {
  name: "GUARDIAN",
  role: "Personal watch on addresses people submit (watch-only)",
  everySeconds: 300,
  async run(ctx) {
    const { createHash } = await import("node:crypto");
    const list = loadWatchlist();
    const results: GuardianResult["results"] = [];
    for (const w of list) {
      const a = classifyAddress(w.address);
      let live = false;
      let v = verdict(a);
      if (ctx.live && a.valid) {
        try {
          v = verdict(a, summariseStats(await addressStats(w.address)));
          live = true;
        } catch (e) {
          ctx.log(`lookup failed: ${(e as Error).message}`);
        }
      }
      // Public reports carry a salted hash, never the address itself: privacy for watchers.
      const addressHash = createHash("sha256").update(`canary:${w.sub}:${w.address}`).digest("hex").slice(0, 16);
      results.push({ addressHash, type: a.type, level: v.level, live });
    }
    ctx.log(`checked ${results.length} watched addresses`);
    return { kind: "watch", sample: !results.some((r) => r.live), data: { checked: results.length, results } };
  },
};
