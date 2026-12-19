// Builds site/dist from site/src:
//  index.html  ← classifier (src/classify.ts) bundled inline
//  agents.html ← real signed reports (site/src/data/reports.json) inlined
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const r = await build({ entryPoints: ["src/classify.ts"], bundle: true, format: "iife", globalName: "CanaryCore", minify: true, write: false, target: "es2020", platform: "browser" });
const js = r.outputFiles[0]!.text;
mkdirSync("../site/dist", { recursive: true });

const index = readFileSync("../site/src/index.html", "utf8");
if (!index.includes("/*__CANARY_CORE__*/")) throw new Error("index.html: placeholder missing");
writeFileSync("../site/dist/index.html", index.replace("/*__CANARY_CORE__*/", () => js));

const agents = readFileSync("../site/src/agents.html", "utf8");
const reports = readFileSync("../site/src/data/reports.json", "utf8").trim();
JSON.parse(reports); // fail the build on bad JSON
if (!agents.includes("/*__REPORTS__*/[]")) throw new Error("agents.html: placeholder missing");
writeFileSync("../site/dist/agents.html", agents.replace("/*__REPORTS__*/[]", () => reports.replace(/</g, "\\u003c")));

console.log(`site/dist written: index.html (classifier ${js.length} bytes), agents.html (${JSON.parse(reports).length} reports)`);
