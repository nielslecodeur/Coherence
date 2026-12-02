# Plan et statut

Build Before Q-Day (QoreChain Developer Fest), track Protocol Builders. Deadline 2 déc. 2026 23:59 UTC.

## Statut final (2 déc. 2026, avant le gel)
- **Build terminé, rien de coupé** : les 6 exigences du track prouvées sur `qorechain-diana` (rollup `coherence-diana`, transactions dans [`PROOF.md`](PROOF.md)), plus les deux bonus de l'ordre de coupe : `VerdictRegistry` sur l'EVM diana (`pqcVerify`) et un vrai job IBM sur `ibm_kingston`.
- **Web** : site public sur GitHub Pages (snapshot diana), Lab live en local (vrais jobs testnet, dont « try to cheat »), simulation dans le navigateur, jeu « Spot the 3 hidden traps », badge EVM, reçu vérifié contre la chaîne.
- **Audits** #7 et #8 corrigés des deux côtés (#9, #13, #28, #29, #37) ; issues #7 et #27 fermées ; PR #1 à #37 fusionnées, aucune ouverte.
- **Livrables** : vidéo de démo (2:46) et couverture faites ; soumission par Niels.
- Les fiches ci-dessous sont le journal de passage de relais, gardé tel quel.

## Avant de coder (team-rules §0)
- [x] Idée choisie : **Coherence** (30/11)
- [x] Pitch en une phrase + parcours de démo : validés par Noé et Niels (1er déc.)
- [x] Don de ~12 010 QOR de testnet reçu (stake 10 000 + slot 1 000 + bond 1 000)
- [x] Contrats v1 (`interfaces.md`, `packages/types`) + verdict testé (`packages/verdict`, 17 tests) + circuits Qiskit (`quantum/`, 3 tests)
- [x] Faux client chaîne (mock) : première tâche de Dev A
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
- **1er déc. ~02:00 (Claude pour Niels) — ce qui marche :** A1 à A7 faits en mock, PR #1 → #5 empilées (à fusionner dans l'ordre). Parcours complet avec le vrai Qiskit : `node apps/api/src/cli.ts demo` (Honest Q payé ~80 %, Lazy Q slashé ~0 %, retrait payé une fois, lot frauduleux contesté et rejeté). API : `node apps/api/src/server.ts` (fixtures), `COHERENCE_LIVE=1` (marché mock en direct), `QORE_MODE=diana QORE_ROLLUP_ID=…` (testnet). Tests : `pnpm test` (17 + 32 + 5), `cd quantum && uv run pytest` (5).
- **Ce qui reste :** passer sur diana dès que les comptes sont financés (`node scripts/init-accounts.mjs` les a créés, `state/` ignoré par git) : opérateur `qor1squzlp02cwnkcerh7t3m94exgqas6mg5rln7ez` (~12 010 QOR), watchtower `qor17t0tyk2yn8347c9ynqx9y2dm0u6zlntusccaey`, lab `qor18pelrap7j9upqnsg6p44k3nm435aspyxyvvean`, honest-q `qor12q56rj4z4lr863m5armnu33kwahaj3uzdsyrd6`, lazy-q `qor109t0962pumw4usxh3ym7w9llzgyp8q4uhe9zan` (~30 QOR chacun). Puis les commandes de `docs/PROOF.md` (le journal se remplit tout seul). Bonus : job IBM (`QISKIT_IBM_TOKEN` puis `uv run python -m coherence_q.ibm submit runs/ibm.json`, à lancer tôt) ; `VerdictRegistry` EVM non commencé (premier coupé).
- **Attention contrat :** une entrée d'inbox fait au plus **6 Kio** (pas 128 Ko) ; les gros posts sont découpés (`readPosts`). Détails dans `interfaces.md`.
- **1er déc. ~12:00 (Claude pour Niels) :** audit #7, points 1 à 6 corrigés dans la PR #9 (lockfile + CI, counts validés, watchtower obligatoire / 503, séquestre rejoué dans le moteur qledger, posts liés à leur auteur, gunzip plafonné à 1 Mio), chaque correctif avec ses tests hostiles. Tests : verdict 28, chain 43, api 31, web 47, quantum 5.
- **Diana :** lab financé au faucet (100 QOR) puis réparti avec `scripts/fund.mjs` (PR #8) : honest-q 15, lazy-q 15, watchtower 10 ; opérateur toujours à 0 (dotation demandée sur Discord).
- **Pour Noé :** `recheck()` peut renvoyer `reasons: ["malformed"]` (le panneau affiche bien « Mismatch », mais ses 3 lignes de contrôle restent cochées) ; les points 7 à 11 de l'audit sont côté web.
- **1er déc. 12:40 (Claude pour Niels) — diana FAIT :** rollup `coherence-diana`, les 6 exigences prouvées dans `PROOF.md` (lots signés et finalisés, retrait payé une fois, reçu VALID / modifié NOT VALID, verdicts + lot faux rejeté, ML-KEM). `/security-review` : rien de HIGH/MEDIUM.
- **Reste :** caution de l'opérateur saisie (1 000 → 0) ; tout nouveau lot demande d'abord `bond` (il reste ~3 000 QOR). API diana : `QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana node apps/api/src/server.ts`.
- **Pour Noé :** points 7 à 11 de l'audit (web), le proxy Vite (9) d'abord pour afficher les vrais jobs ; vidéo + couverture.
- **1er déc. soir (Claude pour Niels) :** `VerdictRegistry` déployé (#15) ; lab live côté API (#18) validé par un vrai « essaie de tricher » condamné ; audit #8 F1-F3, F6-F8 corrigés (#28, #29) ; GitHub Pages passé sur Actions ; simulation dans le navigateur (`packages/sim` + panneau Lab) en PR #30, **à relire par Noé**.
- **Reste :** vidéo (script à mettre à jour avec le lab live, la triche condamnée et le badge EVM), soumission (brouillon de Niels, lien vidéo à ajouter), fermeture des issues #7 et #27.
- **Diana :** caution de l'opérateur reposée (1 000 QOR) ; budget du lab live dans `state/lab-budget-coherence-diana.json` (10 jobs au total).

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
- **1er déc. ~14:30 (Claude pour Noé) — audit #7, points 7 à 11 FAITS (branche `dev-b/audit-web`) :** (7) le mock web lit `packages/types/fixtures` comme l'API, test de parité qui lance l'API en mock ; (8) la timeline et les textes payé/slashé suivent la finalité du batch (transfert seul, batch non final, contesté, rejeté, final) ; (9) proxy Vite `/api` → `:8787` (`COHERENCE_API_URL`), vérifié au navigateur ; (10) reçu vérifié dans le navigateur avec le RDK en mode chain : VALID / NOT VALID (test d'altération), erreurs jamais VALID ; (11) Lab en lecture seule, textes selon le mode, chiffres lus dans les données (D6). Plus le correctif `malformed` du Re-check. Tests web 76 (+1 live Diana avec `COHERENCE_LIVE_DIANA=1`).
- **Pour Niels :** pour lancer l'API diana hors de ta machine, il faut `WATCHTOWER_ADDRESS` + `WATCHTOWER_DSA_PUBKEY` (clé publique, sans risque) : merci de les publier dans le README racine pour que le juge puisse lancer le web sur les vraies données.
