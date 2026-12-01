# Plan et statut

Build Before Q-Day (QoreChain Developer Fest), track Protocol Builders. Deadline 2 déc. 2026 23:59 UTC.

## Avant de coder (team-rules §0)
- [x] Idée choisie : **Coherence** (30/11)
- [x] Pitch en une phrase + parcours de démo : validés par Noé et Niels (1er déc.)
- [ ] Don de ~12 010 QOR de testnet reçu (stake 10 000 + slot 1 000 + bond 1 000)
- [x] Contrats v1 (`interfaces.md`, `packages/types`) + verdict testé (`packages/verdict`, 17 tests) + circuits Qiskit (`quantum/`, 3 tests)
- [ ] Faux client chaîne (mock) : première tâche de Dev A
- [x] Découpage Dev A (Niels, technique) / Dev B (Noé, web) + propriété des fichiers (`team-rules.md` §1-2)
- [x] Chacun dessine le parcours de démo sans écran (validé par Noé et Niels, 1er déc.)

## Équipe
| Qui | Focus |
|---|---|
| Dev A (Niels) | technique : chaîne, rollup, quantique, verdict, watchtowers, API |
| Dev B (Noé) | interface web : Lab, fournisseurs, suivi, page juge Re-check, reçu |

## Fiches de passage de relais
### Dev A
### Dev B
- **Marche :** les 5 routes mock, les filtres, le vrai Re-check Honest/Lazy et le rejet d’une preuve falsifiée ; reçus explicitement non vérifiés en mock ; desktop + 320/390 px ; 47 tests web et build production verts.
- **Reste :** basculer `VITE_QORE_MODE=diana` quand A6 expose l’API, puis brancher le vérificateur RDK de Dev A pour un reçu réel ; aucune transaction Diana n’a été envoyée par le web.
- **Lancer :** `pnpm --filter @coherence/web dev` depuis la racine ; contrats et parcours dans `apps/web/README.md`, branche `dev-b/web-app`.

## Passage de relais — 1er déc., ~01:00 (Claude, pour Noé et Niels)

**Fait (tout est testé, `pnpm test` et `cd quantum && uv run pytest`) :**
- `packages/types` : le contrat complet (posts de l'inbox, read model `JobView`/`ProviderView`, routes API). Source de vérité.
- `packages/verdict` : racine de Merkle des résultats, preuves, engagement des pièges, scoring, `recheck` (ce que la page juge exécute), messages à signer. 17 tests.
- `quantum/` : circuits pièges BV **déguisés** (permutation des qubits + paires de portes qui s'annulent), circuits « réels » de même forme, fournisseurs `honest_noisy` (Aer + `FakeTorino`), `honest_ideal`, `lazy`. 3 tests. `uv sync` puis `uv run python -m coherence_q.gen_runs <dir>`.
- `packages/types/fixtures/runs/{honest-q,lazy-q}.json` : vraies exécutions (circuits OpenQASM 3, pièges, counts).
- Prouvé : un post non-qledger dans l'inbox est un no-op (`qorechain-core/x/rdk/qledger/exec.go`) ; rejeu d'un rollup depuis la chaîne (`spikes/s1-replay`) ; fenêtre testnet 3 600 s.

**Dev A (Niels) — à lancer dans cet ordre (prompt pour ton agent : « lis CLAUDE.md, docs/team-rules.md, docs/interfaces.md et la fin de docs/plan.md, puis fais les tâches A1 à A8 dans l'ordre, TDD sur A2 et A4 ») :**
- **A1. Fixtures du read model** (bloque le web de Noé, à faire en premier, ~30 min) : `scripts/build-fixtures.mjs` lit `fixtures/runs/*.json`, calcule avec `@coherence/verdict` `resultRoot`, `trapCommitment`, verdicts, preuves, et écrit `packages/types/fixtures/providers.json` et `jobs.json` (un job Honest Q `final`/pay, un job Lazy Q `final`/slash avec `reveal`, un job `answered`). Les hash de tx peuvent être factices en mock (marqués `"mock"`).
- **A2. `packages/chain`** : client RDK (`@qorechain/rdk` 0.9.0, voir `spikes/s1-replay` et l'atelier 4 `qorechain/build-before-qday/workshop-4/01-rollup/rollup.mjs`) + **mock** (`QORE_MODE=mock`, `MockTxClient` du RDK) : créer le rollup (qledger-v1, based), bond, dépôts, transferts qledger, `postRollupData` des posts, lots (`planQledgerBatch` + `submitBatch`), retraits, reçus (`buildSettlementReceipt`, mode `chain`).
- **A3. Clés** : ML-DSA-87 applicatif (`@noble/post-quantum`), ML-KEM-1024 (`kemKeypairFromSeed`, `registerKemKeyMsg`), enveloppes `sealEnvelope`/`openEnvelope`. Clés dans un dossier ignoré par git.
- **A4. Orchestrateur de job** (`apps/api` ou `scripts/`) : labo → fournisseur (Python via `uv run`) → watchtower verdict → règlement, de bout en bout en mock, puis sur diana.
- **A5. Watchtower de règlement** : rejeu + `buildQledgerFraudProof` + `challengeBatch` (scène « lot frauduleux »).
- **A6. `apps/api`** : routes de `ApiRoutes`, reconstruites depuis la chaîne (relire l'inbox).
- **A7. `docs/PROOF.md`** (chaque tx diana avec hash) et `docs/threat-model.md`.
- **A8 (bonus, dans l'ordre de coupe)** : vrai job IBM, contrat EVM `VerdictRegistry`.
- Bloquant humain : **don de ~12 010 QOR** (message prêt dans `~/Developer/hackathons/qorechain/HUMAN_STEPS.md`) ; tout se fait en mock en attendant.

**Dev B (Noé) — `apps/web`** : pages Lab, fournisseurs, suivi des jobs, page juge « Re-check » (`recheck()` de `@coherence/verdict` dans le navigateur), reçu ; contre les fixtures (`QORE_MODE=mock`) dès que A1 est poussé.
