# VerdictRegistry

An EVM contract on QoreChain that checks Coherence's trap verdicts.
Deployed on `qorechain-diana` (EVM chain id 9800) at `0x55a906e5721a3efaf3d215b842b6b94a7523b725`.

- `record(verdict, pubkey, signature)`: the key must be the watchtower's (keccak256 fixed at deploy).
  The contract rebuilds `coherence/v1/verdict|<canonical JSON>` from the verdict's numbers, re-derives every trap's rate and pass, refuses a pay or slash that the traps do not support, checks the ML-DSA-87 signature with the `pqcVerify` precompile (`0x…0a01`), and records the job once.
- `recorded(jobId)`, `verdictMessage(verdict)`, `check(verdict)`: views.
- It does not check the trap commitment or the Merkle proofs: they use SHA3-256, and the EVM only has keccak256. Anyone can still check those in the browser with `recheck`.

```sh
pnpm --filter @coherence/registry test                   # compile (solc-js 0.8.28) + 12 tests, pqcVerify emulated with real ML-DSA-87
node packages/registry/scripts/registry.ts status        # contract and recorded verdicts on diana
node packages/registry/scripts/registry.ts attack        # simulate forged verdicts (no transaction): refused
```

Deploying again needs `account`, `register`, `window` (QoreChain admits EVM transactions only inside a window opened by a hybrid-signed message), then `deploy` and `record`.
