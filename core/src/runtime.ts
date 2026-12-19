/**
 * CANARY agent runtime.
 *   npm run agents:once         run every agent once, write signed reports, exit
 *   npm run agents              run forever on each agent's schedule
 * Flags: --live (use mempool.space), --anchor (write each report's hash to Solana devnet)
 * Reports land in ./out/reports/*.json; agent keys in ./keys/*.json (Solana keypair format).
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { guardian } from "./agents/guardian.js";
import { herald } from "./agents/herald.js";
import { oracle } from "./agents/oracle.js";
import { scanner } from "./agents/scanner.js";
import { sentinel } from "./agents/sentinel.js";
import type { Agent, AgentContext } from "./agents/types.js";
import { loadOrCreateKey, signReport, type AgentKey, type AgentName, type SignedReport } from "./report.js";

export const AGENTS: Agent[] = [scanner, sentinel, oracle, guardian, herald];

export interface RuntimeOptions {
  outDir?: string;
  keyDir?: string;
  live?: boolean;
  anchor?: (r: SignedReport) => Promise<string | null>;
  log?: (line: string) => void;
  now?: () => Date;
}

export class Runtime {
  readonly latest: Partial<Record<AgentName, SignedReport>> = {};
  private seq: Record<string, number> = {};
  private keys = new Map<AgentName, AgentKey>();
  private outDir: string;
  constructor(private agents: Agent[] = AGENTS, private opt: RuntimeOptions = {}) {
    this.outDir = opt.outDir ?? "out";
    const keyDir = opt.keyDir ?? "keys";
    for (const a of agents) this.keys.set(a.name, loadOrCreateKey(a.name, keyDir));
    const seqPath = `${this.outDir}/seq.json`;
    if (existsSync(seqPath)) this.seq = JSON.parse(readFileSync(seqPath, "utf8"));
  }

  publicKeys(): Record<string, string> {
    return Object.fromEntries([...this.keys].map(([n, k]) => [n, k.publicKey]));
  }

  async runAgent(agent: Agent): Promise<SignedReport> {
    const log = this.opt.log ?? ((l: string) => console.log(l));
    const now = this.opt.now?.() ?? new Date();
    const ctx: AgentContext = {
      now,
      live: !!this.opt.live,
      latest: this.latest,
      log: (m) => log(`[${now.toISOString()}] ${agent.name.padEnd(8)} ${m}`),
    };
    const out = await agent.run(ctx);
    const seq = (this.seq[agent.name] = (this.seq[agent.name] ?? 0) + 1);
    const report = signReport(this.keys.get(agent.name)!, {
      v: 1, agent: agent.name, kind: out.kind, seq, createdAt: now.toISOString(), sample: out.sample, data: out.data,
    });
    this.latest[agent.name] = report;
    mkdirSync(`${this.outDir}/reports`, { recursive: true });
    writeFileSync(`${this.outDir}/reports/${agent.name.toLowerCase()}-${String(seq).padStart(6, "0")}.json`, JSON.stringify(report, null, 2));
    writeFileSync(`${this.outDir}/latest.json`, JSON.stringify(this.latest, null, 2));
    writeFileSync(`${this.outDir}/seq.json`, JSON.stringify(this.seq));
    if (this.opt.anchor) {
      try {
        const sig = await this.opt.anchor(report);
        if (sig) ctx.log(`anchored on Solana: ${sig}`);
      } catch (e) {
        ctx.log(`anchor failed (report kept locally): ${(e as Error).message}`);
      }
    }
    return report;
  }

  async runOnce(): Promise<SignedReport[]> {
    const out: SignedReport[] = [];
    for (const a of this.agents) out.push(await this.runAgent(a));
    return out;
  }

  /** Each agent on its own timer. Errors are logged, never fatal: a watchdog must not die quietly. */
  start(): () => void {
    const timers = this.agents.map((a) => {
      const tick = () => this.runAgent(a).catch((e) => console.error(`${a.name} crashed: ${e.message}`));
      void tick();
      return setInterval(tick, a.everySeconds * 1000);
    });
    return () => timers.forEach(clearInterval);
  }
}

const isMain = process.argv[1]?.endsWith("runtime.ts") || process.argv[1]?.endsWith("runtime.js");
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const anchor = args.has("--anchor") ? (await import("./anchor.js")).anchorReport : undefined;
  const rt = new Runtime(AGENTS, { live: args.has("--live"), ...(anchor ? { anchor } : {}) });
  console.log("CANARY agents online. Public keys:", rt.publicKeys());
  if (args.has("--once")) await rt.runOnce();
  else rt.start();
}
