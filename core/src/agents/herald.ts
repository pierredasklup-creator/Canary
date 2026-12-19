import type { Agent } from "./types.js";
import type { ScanResult } from "./scanner.js";
import type { SentinelResult } from "./sentinel.js";
import type { QDayEstimate } from "./oracle.js";

export interface Briefing {
  title: string;
  lines: string[];
  delivered: string[];
}

export function composeBriefing(scan?: ScanResult, alert?: SentinelResult, q?: QDayEstimate, date = new Date()): Briefing {
  const d = date.toISOString().slice(0, 10);
  const lines: string[] = [];
  lines.push(alert ? `Alert level: ${alert.level}. ${alert.moved24h === 0 ? "The old coins are still asleep." : `${alert.moved24h} dormant early outputs moved in 24h.`}` : "Alert level: no reading yet.");
  if (q) lines.push(`Q-Day clock: around ${Math.floor(q.year)} (could be ${Math.floor(q.low)}–${Math.floor(q.high)}). An estimate, not a prophecy.`);
  if (scan) lines.push(`Exposed share of scanned value: ${(scan.exposedShare * 100).toFixed(1)}%.`);
  lines.push("Check your address at canary (watch-only). We never ask for keys or seed phrases.");
  return { title: `CANARY briefing ${d}`, lines, delivered: [] };
}

async function sendTelegram(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return false;
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
  });
  return r.ok;
}

export const herald: Agent<Briefing> = {
  name: "HERALD",
  role: "Turns agent output into short human updates",
  everySeconds: 24 * 3600,
  async run(ctx) {
    const b = composeBriefing(
      ctx.latest.SCANNER?.body.data as ScanResult | undefined,
      ctx.latest.SENTINEL?.body.data as SentinelResult | undefined,
      ctx.latest.ORACLE?.body.data as QDayEstimate | undefined,
      ctx.now,
    );
    const text = [b.title, ...b.lines].join("\n");
    try {
      if (await sendTelegram(text)) b.delivered.push("telegram");
    } catch (e) {
      ctx.log(`telegram failed: ${(e as Error).message}`);
    }
    ctx.log(b.delivered.length ? `briefing sent via ${b.delivered.join(", ")}` : "briefing composed (no channels configured)");
    return { kind: "briefing", sample: false, data: b };
  },
};
