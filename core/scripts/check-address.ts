// npm run check -- <address> [--offline]   Plain-English verdict for one address.
import { classifyAddress, summariseStats, verdict } from "../src/classify.js";
import { addressStats } from "../src/esplora.js";

const [addr, flag] = process.argv.slice(2);
if (!addr) { console.error("usage: npm run check -- <bitcoin address>"); process.exit(1); }
const info = classifyAddress(addr);
let v = verdict(info);
if (info.valid && flag !== "--offline") {
  try { v = verdict(info, summariseStats(await addressStats(addr))); } catch (e) { console.error(`(live lookup failed: ${(e as Error).message})`); }
}
console.log(`\n${info.label}  →  ${v.level.toUpperCase()}\n${v.headline}\n\n${v.why}\n`);
for (const a of v.actions) console.log(` • ${a}`);
if (v.history) console.log(`\nreceived ${v.history.received} · spent ${v.history.spent} · balance ${(v.history.balanceSats / 1e8).toFixed(8)} BTC`);
