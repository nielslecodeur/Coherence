// Compile the contracts with solc-js 0.8.28 (no Foundry needed):
//   contracts/VerdictRegistry.sol -> src/artifact.json
//   contracts/CoherenceEscrow.sol -> src/escrow-artifact.json
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const solc = createRequire(import.meta.url)("solc");
const dir = new URL("../", import.meta.url);
const read = (f: string) => readFileSync(new URL(`contracts/${f}`, dir), "utf8");
// Each contract is compiled on its own, so VerdictRegistry's bytecode does not depend on the escrow's sources.
const targets = [
  { sources: ["VerdictRegistry.sol"], name: "VerdictRegistry", out: "src/artifact.json", runs: 200, viaIR: true },
  { sources: ["CoherenceEscrow.sol"], name: "CoherenceEscrow", out: "src/escrow-artifact.json", runs: 200, viaIR: true },
];
for (const t of targets) {
  const input = {
    language: "Solidity",
    sources: Object.fromEntries(t.sources.map((f) => [f, { content: read(f) }])),
    settings: { optimizer: { enabled: true, runs: t.runs }, viaIR: t.viaIR, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors ?? []).filter((e: { severity: string }) => e.severity === "error");
  for (const e of errors) console.error(e.formattedMessage);
  if (errors.length) process.exit(1);
  const c = out.contracts[t.sources[0]][t.name];
  writeFileSync(new URL(t.out, dir), JSON.stringify({ compiler: solc.version(), abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` }, null, 2) + "\n");
  console.log(`${t.name} compiled with solc ${solc.version()}: ${c.evm.bytecode.object.length / 2} bytes`);
}
