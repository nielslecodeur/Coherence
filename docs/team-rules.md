# Règles d'équipe — à lire par chaque agent avant de coder

Build Before Q-Day (QoreChain), track **Protocol Builders**. Réseau : testnet `qorechain-diana` uniquement.
**Gel des fonctionnalités : mer. 2 déc. 17:00 Paris (16:00 UTC). Soumission visée : 22:00 Paris. Deadline : 3 déc. 00:59 Paris (2 déc. 23:59 UTC).**
Deux devs, deux agents Claude, en parallèle. Le but de ces règles : ne jamais se marcher dessus.

## 0. Avant de coder (méthode, non négociable)
Pas de code produit tant que ces points ne sont pas cochés dans `docs/plan.md` : idée choisie, pitch en une phrase,
parcours de démo avec le moment « wow », contrats (`docs/interfaces.md`) écrits, chaque dev sait dessiner le parcours
de démo sans écran. **Les spikes (dossier `spikes/`) sont autorisés avant** : ils servent à dérisquer, pas à construire.

## 1. Qui fait quoi
Idée : **Coherence** (`docs/demo-flow.md`). Découpage décidé le 1er déc. (`docs/decisions.md`, D4).
- **Dev A (Niels), « technique : chaîne, quantique et règlement »** : rollup qledger-v1 (création, dépôts, séquestre, paiements, cautions, lots, retraits, reçus), clés ML-DSA / ML-KEM et enveloppes scellées, watchtowers (verdict des pièges + preuve de fraude), circuits et pièges (Qiskit), compilation aléatoire, fournisseurs Honest Q / Lazy Q (Aer + `FakeTorino`, IBM en bonus), calcul du verdict (paquet TS partagé), API lue par le web, scripts d'amorçage, `docs/PROOF.md`, `docs/threat-model.md`.
- **Dev B (Noé), « interface web »** : pages Lab (envoi d'un job), fournisseurs, suivi des jobs et verdicts, page juge « Re-check » (refait le comptage dans le navigateur avec `packages/verdict`), reçu vérifié dans la page, liens explorateur, connexion QoreX si utile.
- Pitch, vidéo, README : les deux, à partir du gel.

## 2. Propriété des fichiers
Un agent **ne modifie que les fichiers de son dev**. S'il a besoin d'un changement chez l'autre, il le signale à son humain au lieu de le faire.

| Dev A | Dev B | Partagés (commit dédié, annoncé dans la PR) |
|---|---|---|
| `packages/chain/**` | `apps/web/**` | `docs/interfaces.md`, `packages/types/**` (types + fixtures JSON) |
| `apps/watchtower/**`, `apps/api/**` | | |
| `quantum/**` (Python), `packages/verdict/**` | | |
| `scripts/**`, `docs/PROOF.md`, `docs/threat-model.md` | | |
| `spikes/a-*` | `spikes/b-*` | |

## 3. Git
- Branches courtes : `dev-a/<sujet>`, `dev-b/<sujet>`. Jamais de `push --force` sur `main`.
- **Fusion dans `main` par PR GitHub**, y compris les changements de contrat partagé : un commit dédié dans la PR, annoncé dans sa description.
- **Dépendances** dans un commit à part (sur `main` ou leur propre PR), pour éviter les conflits de lockfile.
- **Points de synchro** (fusion dans `main`, chacun fait un rebase sur `main` avant) : **mar. 1er déc. 13:00, 19:00, 23:00 ; mer. 2 déc. 10:00, 14:00, 17:00 (gel)**. Entre deux synchros, on fusionne plus souvent si c'est vert.
- Avant de fusionner : `pnpm test` doit passer.
- **Jamais de commit** de clés, mnémoniques, `.env`, fichiers de comptes (`*.key`, `accounts/`, `state/`). Seul `.env.example` est versionné. Le repo devient public à la soumission : l'historique doit être propre.
- Pas de ligne d'attribution IA dans les messages de commit (l'usage de l'IA est documenté dans `AI_USAGE.md`).

## 4. Travailler sans attendre l'autre
- Les contrats (`docs/interfaces.md`) et un **faux client chaîne** (`MockTxClient` du RDK ou un fake maison) sont écrits **avant** de se séparer.
- Chacun développe et teste contre le faux ; variable `QORE_MODE=mock|diana` : on passe sur `diana` quand la brique réelle est prête.
- Le web (Dev B) se construit contre les JSON d'exemple et les fixtures de `docs/interfaces.md` tant que l'API de Dev A n'est pas prête ; bascule par `QORE_MODE`.
- Toute transaction diana réelle : son hash va dans `docs/PROOF.md` (le jury vérifie on-chain, 25 % de la note).

## 5. Méthode (plugin mattpocock-skills, mode hackathon)
- Question de conception ou d'interface → skill `prototype` (jetable, plusieurs variantes).
- Bloqué plus de 20 min sur un bug → skill `diagnosing-bugs`.
- **TDD (skill `tdd`) uniquement** sur : le calcul du verdict des pièges (`packages/verdict`), l'engagement et la révélation des pièges, la construction des transactions qledger du séquestre (paiement, caution, retrait). Le reste se vérifie à la main ou avec un test de fumée.
- À ne pas utiliser : `/implement` en TDD partout, `/to-spec`, `/to-tickets`, `/triage`, `/wayfinder`, `/improve-codebase-architecture`, `/setup-matt-pocock-skills`.
- Avant le gel : `/security-review` sur les clés, la signature et les transactions.
- Chaque friction avec les outils QoreChain → une ligne dans `docs/dx-notes.md`.
- Fin de session ou passage de relais : 3 lignes en bas de sa fiche dans `docs/plan.md` (ce qui marche, ce qui reste, comment lancer).

## 6. Périmètre de la démo
Les 6 exigences du track apparaissent avec de vraies transactions diana :
lots signés ML-DSA, retrait, reçu de règlement vérifié, watchtower, protection ML-KEM, modèle de menaces (`docs/threat-model.md`).
Doit marcher (`docs/demo-flow.md`) : circuit scellé + engagement des pièges ; Honest Q payé ; **Lazy Q pris, caution au labo** ; Re-check dans le navigateur ; reçu vérifié ; lot frauduleux rejeté par la chaîne ; retrait sur QoreChain.
Options, dans l'ordre : page juge soignée → re-simulation des petits circuits → vrai job IBM → contrat EVM `VerdictRegistry` (`pqcVerify`).

## 7. Ordre de coupe et gel
- À 17:00 le 2 déc., plus de nouvelle fonctionnalité : correctifs, README, vidéo, `AI_USAGE.md`.
- Ordre de coupe (premier coupé en premier) : contrat EVM `VerdictRegistry` → vrai job IBM → re-simulation des petits circuits → finitions de la page juge → compilation aléatoire avancée (on garde la permutation de qubits). **Jamais coupés :** les 6 exigences, la scène Lazy Q, le retrait, le reçu, le lot frauduleux.
- Vidéo de 3 min tournée scène par scène dès que le parcours marche, pas la nuit de la clôture.
