// Bundles src/classify.ts into a browser IIFE and inlines it into site/src/index.html -> site/dist/index.html
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const r = await build({ entryPoints: ["src/classify.ts"], bundle: true, format: "iife", globalName: "CanaryCore", minify: true, write: false, target: "es2020", platform: "browser" });
const js = r.outputFiles[0]!.text;
const tpl = readFileSync("../site/src/index.html", "utf8");
if (!tpl.includes("/*__CANARY_CORE__*/")) throw new Error("placeholder missing");
mkdirSync("../site/dist", { recursive: true });
writeFileSync("../site/dist/index.html", tpl.replace("/*__CANARY_CORE__*/", () => js));
console.log(`site/dist/index.html written (classifier ${js.length} bytes)`);
