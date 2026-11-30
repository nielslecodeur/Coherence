# Règles d'équipe — à lire par chaque agent avant de coder

Build Before Q-Day (QoreChain), track **Protocol Builders**. Réseau : testnet `qorechain-diana` uniquement.
**Gel des fonctionnalités : mer. 2 déc. 17:00 Paris (16:00 UTC). Soumission visée : 22:00 Paris. Deadline : 3 déc. 00:59 Paris (2 déc. 23:59 UTC).**
Deux devs, deux agents Claude, en parallèle. Le but de ces règles : ne jamais se marcher dessus.

## 0. Avant de coder (méthode, non négociable)
Pas de code produit tant que ces points ne sont pas cochés dans `docs/plan.md` : idée choisie, pitch en une phrase,
parcours de démo avec le moment « wow », contrats (`docs/interfaces.md`) écrits, chaque dev sait dessiner le parcours
de démo sans écran. **Les spikes (dossier `spikes/`) sont autorisés avant** : ils servent à dérisquer, pas à construire.

## 1. Qui fait quoi
**À remplir quand l'idée est choisie** (session de conception, consignée dans `docs/decisions.md`).
- **Dev A, « <à nommer> »** : <périmètre>
- **Dev B, « <à nommer> »** : <périmètre>
- Pitch, vidéo, README : les deux, à partir du gel.

## 2. Propriété des fichiers
Un agent **ne modifie que les fichiers de son dev**. S'il a besoin d'un changement chez l'autre, il le signale à son humain au lieu de le faire.

| Dev A | Dev B | Partagés (commit dédié, annoncé dans la PR) |
|---|---|---|
| <dossiers, à remplir> | <dossiers, à remplir> | `docs/interfaces.md`, types et fixtures partagés |
| | | `package.json` racine, `pnpm-lock.yaml` |
| | | `README.md`, `AI_USAGE.md`, `docs/plan.md`, `docs/decisions.md`, `CLAUDE.md`, ce fichier |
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
- L'interface se construit contre les JSON d'exemple de `docs/interfaces.md` tant que le back n'est pas prêt.
- Toute transaction diana réelle : son hash va dans `docs/PROOF.md` (le jury vérifie on-chain, 25 % de la note).

## 5. Méthode (plugin mattpocock-skills, mode hackathon)
- Question de conception ou d'interface → skill `prototype` (jetable, plusieurs variantes).
- Bloqué plus de 20 min sur un bug → skill `diagnosing-bugs`.
- **TDD (skill `tdd`) uniquement** sur le cœur vérifiable (à préciser avec l'idée : racines, preuves, règles qui décident d'un refus). Le reste se vérifie à la main ou avec un test de fumée.
- À ne pas utiliser : `/implement` en TDD partout, `/to-spec`, `/to-tickets`, `/triage`, `/wayfinder`, `/improve-codebase-architecture`, `/setup-matt-pocock-skills`.
- Avant le gel : `/security-review` sur les clés, la signature et les transactions.
- Chaque friction avec les outils QoreChain → une ligne dans `docs/dx-notes.md`.
- Fin de session ou passage de relais : 3 lignes en bas de sa fiche dans `docs/plan.md` (ce qui marche, ce qui reste, comment lancer).

## 6. Périmètre de la démo
**À remplir avec l'idée.** Les 6 exigences du track doivent apparaître avec de vraies transactions diana :
lots signés ML-DSA, retrait, reçu de règlement vérifié, watchtower, protection ML-KEM, modèle de menaces (`docs/threat-model.md`).
Doit marcher : <scènes>. Options, dans l'ordre : <…>.

## 7. Ordre de coupe et gel
- À 17:00 le 2 déc., plus de nouvelle fonctionnalité : correctifs, README, vidéo, `AI_USAGE.md`.
- Ordre de coupe : **à remplir avec l'idée** (de la première chose à couper à la dernière ; les 6 exigences ne se coupent jamais).
- Vidéo de 3 min tournée scène par scène dès que le parcours marche, pas la nuit de la clôture.
