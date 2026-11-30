# Contrats partagés (v1, 1er déc.)

**Source de vérité : `packages/types/src/index.ts`** (types TS commentés). Ce fichier en résume les règles.
Changer un contrat = commit dédié, annoncé dans la PR, fixtures et tests mis à jour dans le même commit.

## Conventions
- Hex en minuscules sans `0x` ; montants en uqor (chaînes décimales, jamais de flottants).
- Bitstrings dans l'ordre Qiskit : le bit classique 0 est le caractère **le plus à droite**.
- Hash : SHA3-256. Fonctions de référence dans `packages/verdict` (TS, testées) : `canonicalCounts`, `resultRoot`, `merkleProof`, `verifyMerkleProof`, `trapCommitment`, `scoreTraps`, `recheck`, `resultMessage`, `verdictMessage`.

## Paramètres d'un job (D3)
8 circuits de 13 qubits (12 mesurés), dont 3 pièges Bernstein-Vazirani déguisés ; 1 000 tirs ; chaque piège doit atteindre ≥ 3 000 pb (30 %).
Taux mesurés avec pièges déguisés (`packages/types/fixtures/runs/`) : Honest Q sur `FakeTorino` 809 / 771 / 761 sur 1 000 ; Lazy Q 1 / 0 / 0.

## Messages postés dans l'inbox du rollup
JSON UTF-8 `{ "p": "coherence/v1", "type": ... }` via `postRollupData`. **Prouvé (code de la chaîne, `x/rdk/qledger/exec.go`) : un post qui n'est pas une tx qledger est un no-op** ; il prend une place d'inbox (64 entrées max par lot), ≤ 128 Ko, 10 uqor/octet.
| Ordre | type | Posté par | Contenu clé | Scellé ML-KEM pour |
|---|---|---|---|---|
| 0 | `provider.register` | fournisseur | clé publique ML-DSA-87, compte qledger, prix, caution | — |
| 1 | `job.open` | labo | `trapCommitment`, compte séquestre, `circuitsEnvelope` | fournisseur |
| 2 | `job.traps` | labo | `trapsEnvelope` (indices, secrets, sel) | watchtower |
| 3 | `job.result` | fournisseur | `resultRoot`, signature ML-DSA-87 de `resultMessage`, `resultsEnvelope` | labo + watchtower |
| 4 | `job.verdict` | watchtower | scores des pièges, `pass`, `settlement` pay/slash, signature ML-DSA-87 de `verdictMessage` | — |
| 5 | `job.reveal` | watchtower | pièges en clair + leurs counts + preuves de Merkle | — (public : sert au Re-check) |

## Argent (transactions qledger-v1, ML-DSA-44)
- Le labo transfère le prix vers le **compte séquestre du job** (clé tenue par la watchtower, D1) ; le fournisseur y transfère sa caution en acceptant.
- Verdict `pay` : séquestre → fournisseur (prix + caution). Verdict `slash` : séquestre → labo (prix + caution).
- Retraits vers QoreChain après finalisation du lot (fenêtre testnet : 3 600 s), preuve `qledgerWithdrawalProof`.

## API (apps/api, Dev A) → web (apps/web, Dev B)
`GET /api/providers` → `ProviderView[]` · `GET /api/jobs` → `JobView[]` · `GET /api/jobs/:jobId` → `JobView` · `GET /api/receipts/:batchIndex` → reçu RDK · `GET /api/rollup`.
En `QORE_MODE=mock`, le web lit les fixtures `packages/types/fixtures/*.json` (mêmes formes).
