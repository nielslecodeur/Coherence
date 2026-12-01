// Compile contracts/VerdictRegistry.sol with solc-js 0.8.28 (no Foundry needed) into src/artifact.json.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const solc = createRequire(import.meta.url)("solc");
const dir = new URL("../", import.meta.url);
const source = readFileSync(new URL("contracts/VerdictRegistry.sol", dir), "utf8");
const input = {
  language: "Solidity",
  sources: { "VerdictRegistry.sol": { content: source } },
  settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
};
const out = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (out.errors ?? []).filter((e: { severity: string }) => e.severity === "error");
for (const e of out.errors ?? []) console.error(e.formattedMessage);
if (errors.length) process.exit(1);
const c = out.contracts["VerdictRegistry.sol"].VerdictRegistry;
writeFileSync(new URL("src/artifact.json", dir), JSON.stringify({ compiler: solc.version(), abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` }, null, 2) + "\n");
console.log(`VerdictRegistry compiled with solc ${solc.version()}: ${c.evm.bytecode.object.length / 2} bytes`);
