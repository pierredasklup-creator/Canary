import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { buildAnchorTx, MEMO_PROGRAM_ID } from "../src/anchor.js";
import { alertLevel } from "../src/agents/sentinel.js";
import { estimateQDay } from "../src/agents/oracle.js";
import { scan } from "../src/agents/scanner.js";
import { sampleUtxos } from "../src/data/sample.js";
import { AGENTS, Runtime } from "../src/runtime.js";
import { canonical, generateAgentKey, memoFor, signReport, verifyReport, keyFromSecret } from "../src/report.js";

describe("signed reports", () => {
  it("canonical JSON is key-order independent", () => {
    expect(canonical({ b: 1, a: { d: [1, 2], c: "x" } })).toBe(canonical({ a: { c: "x", d: [1, 2] }, b: 1 }));
  });
  it("sign → verify, and tampering is caught", () => {
    const k = generateAgentKey("ORACLE");
    const r = signReport(k, { v: 1, agent: "ORACLE", kind: "qday", seq: 1, createdAt: "2026-12-18T00:00:00.000Z", sample: false, data: { year: 2033 } });
    expect(verifyReport(r).ok).toBe(true);
    const forged = { ...r, body: { ...r.body, data: { year: 2050 } } };
    expect(verifyReport(forged).ok).toBe(false);
    const wrongKey = { ...r, signer: generateAgentKey("ORACLE").publicKey };
    expect(verifyReport(wrongKey).ok).toBe(false);
  });
  it("agent keys are valid Solana keypairs", () => {
    const k = generateAgentKey("SCANNER");
    expect(Keypair.fromSecretKey(k.secret).publicKey.toBase58()).toBe(k.publicKey);
    expect(keyFromSecret("SCANNER", k.secret).publicKey).toBe(k.publicKey);
  });
  it("an agent cannot sign as another agent", () => {
    const k = generateAgentKey("HERALD");
    expect(() => signReport(k, { v: 1, agent: "ORACLE", kind: "x", seq: 1, createdAt: "", sample: true, data: null })).toThrow();
  });
});

describe("anchoring", () => {
  it("builds a memo instruction signed by the agent", () => {
    const k = generateAgentKey("SENTINEL");
    const r = signReport(k, { v: 1, agent: "SENTINEL", kind: "alert", seq: 7, createdAt: "2026-12-18T00:00:00.000Z", sample: true, data: { level: "GREEN" } });
    const kp = Keypair.fromSecretKey(k.secret);
    const tx = buildAnchorTx(r, kp.publicKey);
    const ix = tx.instructions[0]!;
    expect(ix.programId.equals(MEMO_PROGRAM_ID)).toBe(true);
    expect(ix.data.toString()).toBe(memoFor(r));
    expect(memoFor(r)).toMatch(/^CANARY:v1:SENTINEL:alert:7:[0-9a-f]{64}$/);
    expect(ix.keys[0]!.pubkey.equals(kp.publicKey)).toBe(true);
  });
});

describe("agents", () => {
  it("SCANNER totals add up and exposure excludes unspent hashed outputs", () => {
    const r = scan(sampleUtxos(2000));
    const sum = Object.values(r.byClass).reduce((a, c) => a + c.btc, 0);
    expect(Math.abs(sum - r.totalBtc)).toBeLessThan(1e-4);
    expect(r.exposedBtc).toBeLessThan(r.totalBtc);
    expect(r.byClass.p2pk!.outputs).toBeGreaterThan(0);
  });
  it("SENTINEL escalates GREEN → AMBER → RED", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const m = (n: number, btc = 50) => Array.from({ length: n }, (_, i) => ({ label: `o${i}`, btc, minedYear: 2009, movedAt: "2026-12-18T10:00:00Z" }));
    expect(alertLevel([], now).level).toBe("GREEN");
    expect(alertLevel(m(1), now).level).toBe("GREEN");
    expect(alertLevel(m(3), now).level).toBe("AMBER");
    expect(alertLevel(m(10), now).level).toBe("RED");
    expect(alertLevel(m(2, 3000), now).level).toBe("RED");
    // old moves outside the window do not count
    expect(alertLevel(m(10).map((x) => ({ ...x, movedAt: "2026-12-01T00:00:00Z" })), now).level).toBe("GREEN");
  });
  it("ORACLE gives an ordered band in the future", () => {
    const e = estimateQDay(new Date("2026-12-18"));
    expect(e.low).toBeLessThanOrEqual(e.year);
    expect(e.year).toBeLessThanOrEqual(e.high);
    expect(e.year).toBeGreaterThan(2027);
    expect(e.reasoning.length).toBeGreaterThan(2);
  });
  it("runtime runs all five agents once and writes verifiable reports", async () => {
    const dir = mkdtempSync(join(tmpdir(), "canary-"));
    const lines: string[] = [];
    const rt = new Runtime(AGENTS, { outDir: join(dir, "out"), keyDir: join(dir, "keys"), live: false, log: (l) => lines.push(l), now: () => new Date("2026-12-18T12:00:00Z") });
    const reports = await rt.runOnce();
    expect(reports.map((r) => r.body.agent)).toEqual(["SCANNER", "SENTINEL", "ORACLE", "GUARDIAN", "HERALD"]);
    for (const r of reports) expect(verifyReport(r).ok).toBe(true);
    expect(readdirSync(join(dir, "out", "reports"))).toHaveLength(5);
    const herald = reports[4]!.body.data as { lines: string[] };
    expect(herald.lines.join(" ")).toMatch(/never ask for keys/);
    expect(lines.length).toBeGreaterThanOrEqual(5);
  });
});
