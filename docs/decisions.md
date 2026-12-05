# Décisions de conception

Sessions de conception (questions-réponses avec Claude Code, voir `../AI_USAGE.md`). Pour chaque question : ce qui est décidé, pourquoi, ce qu'il en est sorti.

## Session 0 : règles de travail (lun. 30 nov., soir)

| # | Question | Décision | Résultat |
|---|---|---|---|
| 1 | Où vit le code | `~/Developer/GitHub/hack_quant` (repo neuf, construit pendant l'événement) | |
| 2 | Règles d'équipe | Reprises de VeriPress (propriété des fichiers, branches `dev-a/*` `dev-b/*`, PR, synchros, TDD ciblé) | `team-rules.md` |
| 3 | Découpage du travail | Après le choix de l'idée | |

## Session 1 : idée et pitch (lun. 30 nov., nuit)

| # | Question | Décision | Résultat |
|---|---|---|---|
| 4 | Quelle idée | **Coherence** : marché de calcul quantique vérifié par circuits pièges, réglé sur un rollup qledger-v1 (choix de Noé, 30/11) | `demo-flow.md` |
| 5 | Vrai matériel IBM | Bonus, pas une dépendance : simulateur bruité `FakeTorino` partout, un job `ibm_kingston` si la file le permet | spike S7 (Qiskit local prouvé) |
| 6 | Affirmations corrigées avant le pitch | Le fournisseur voit les circuits (ML-KEM protège des autres) ; le verdict des pièges n'est pas imposé par la chaîne ; les pièges sont engagés dans l'inbox avant le job | `demo-flow.md`, « Ce qu'on ne prétend pas » |

## Session 2 : architecture (mar. 1er déc., 00:15 Paris)
Noé a délégué les choix : « le plus propre et faisable en autonomie, sans trop miser sur IBM réel ».

| # | Question | Décision | Pourquoi |
|---|---|---|---|
| D1 | Qui fait respecter le verdict des pièges | Un compte séquestre qledger par job, dont la clé ML-DSA-44 est tenue par la watchtower. Le verdict est **signé ML-DSA-87 et publié dans l'inbox** ; après le job, les pièges sont révélés et **n'importe qui refait le comptage** (page « Re-check »). Contrat EVM `VerdictRegistry` (`pqcVerify`) en option, premier dans l'ordre de coupe | qledger-v1 n'impose que les soldes ; c'est la seule voie qui marche sans brique supplémentaire, et la confiance dans la watchtower devient vérifiable après coup. Dit tel quel dans le modèle de menaces |
| D2 | Où vivent circuits et résultats | Dans l'inbox du rollup (`postRollupData`, ≤ 128 Ko par post) en enveloppes ML-KEM-1024 ; rien sur un serveur à nous | Tout est relisible par le jury depuis la chaîne. **À vérifier (spike S9)** : un post qui n'est pas une tx qledger est-il ignoré sans casser le lot ? Plan B : hash dans l'inbox, contenu en blob DA (`buildDaBlob`) |
| D3 | Pièges | 8 circuits par job dont 3 pièges Bernstein-Vazirani de 12 qubits, 1 000 tirs ; tous les pièges ≥ 30 % de bonnes réponses ; déguisement par permutation aléatoire des qubits et portes ajoutées qui s'annulent ; engagement `SHA3(indices ‖ secrets ‖ sel)` posté avant l'envoi | Mesuré en S7 : honnête bruité 79 %, tricheur 0,1 % ; marge énorme |
| D4 | Découpage | Dev A (Noé) : chaîne et règlement. Dev B (Niels) : quantique et interface. Détail dans `team-rules.md` §1-2 | Une frontière nette : B produit circuits, résultats et verdicts au format de `interfaces.md`, A les règle sur la chaîne |
| D5 | Ordre de coupe et gel | Gel mer. 2 déc. 17:00 Paris. Ordre de coupe dans `team-rules.md` §7 | Vrai IBM = bonus seulement |

| D4 bis | Découpage revu (Noé, 1er déc. 00:30) | **Dev A = Niels** : toute la partie technique (chaîne, rollup, quantique, verdict, watchtowers, API). **Dev B = Noé** : l'interface web (Lab, fournisseurs, suivi, page juge Re-check, reçu). Remplace D4 | Demande de Noé : la plus grosse partie technique à Niels |
| D6 | Lab en lecture seule (audit #7, point 11 ; 1er déc., agent pour Noé, option sûre par défaut de l'audit) | Le web ne crée ni n'envoie de job, dans aucun mode : le Lab ouvre les preuves des jobs créés par la CLI (`cli.ts job`). Les textes dépendent du mode (mock / diana) et aucun ne prétend qu'une transaction a été envoyée | Aucune clé dans le navigateur ; un faux flux d'envoi serait trompeur. Un flux authentifié (QoreX) reste possible après le hackathon |
| D7 | Reçu vérifié dans le navigateur (audit #7, point 10) | `verifySettlementReceipt` du RDK en mode `chain`, chargé à la demande, contre l'API REST publique du testnet (CORS ouvert, vérifié) | Prouvé : reçu réel du batch 1 VALID, racine d'état modifiée NOT VALID, dans Node et dans le navigateur |
| D8 | Lab live dans le web (1er déc., Noé) | Le Lab montre un panneau « Play the lab. Send a real job. » seulement quand le site lit l'API locale lancée avec `COHERENCE_LAB_LIVE=1` (PR #18 de Niels). Le panneau propose Honest Q, Lazy Q ou « Try to cheat » (3 circuits sur 8), puis suit chaque étape avec sa transaction et montre les pièges révélés. Le site public (instantané) ne l'affiche jamais | C'est le flux d'envoi authentifié prévu par l'audit #7 (point 11), en remplacement du « lecture seule » de D6 pour la démo locale : jeton, machine locale, un job à la fois, plafond de jobs |

## Session 3 : après le concours (5 déc., audit externe)
Branche `post-contest/audit-followups`. `main` reste la version jugée (`e80d470`) jusqu'à l'annonce du 16 déc. : un push sur `main` redéploie le site du jury.

| # | Question | Décision | Pourquoi |
|---|---|---|---|
| D9 | Qui déplace l'argent | Contrat **`CoherenceEscrow`** sur l'EVM de QoreChain : séquestre sans clé, réglé par les preuves (engagement, Merkle-somme, signature ML-DSA-87 via `pqcVerify`), échéances pour la watchtower absente et le fournisseur muet | Objection n° 2 de l'audit : la watchtower pouvait payer la mauvaise personne. qledger-v1 n'exécute pas de règle applicative, l'EVM si |
| D10 | Format des résultats vérifiés on-chain | **v2** : arbre de Merkle-somme keccak256 indexé par résultat (`@coherence/verdict/v2`), à côté de v1 inchangé | SHA3-256 en Solidity mesuré à ~110 k gas la permutation : régler Lazy Q dépassait un bloc, et un fournisseur paresseux aurait pu gonfler ses résultats pour se faire payer à l'échéance. v2 : ~113 k gas quel que soit le résultat. keccak256 et SHA3-256 partagent la même permutation : même marge post-quantique |
| D11 | Charge de travail réelle | QAOA MaxCut sur un graphe de 12 nœuds (balayage d'angles p = 1), référence par force brute et statevector ; « utile » = signal ≥ 0,5 | Objection n° 3 : remplacer les circuits de substitution par une tâche dont le résultat compte et se vérifie indépendamment |
| D12 | Mesurer avant d'ajouter | `quantum/coherence_q/experiment.py` : fraude acceptée, sanctions injustes, calcul économisé, utilité quand payé, sur des seeds jamais vues | Objection n° 1 et recommandation « une semaine » de l'audit |
| D13 | Ordre de la démo | L'accueil commence par le reçu vérifié puis altéré, ensuite les pièges, et dit qui tient le séquestre | Point 4 de l'audit |

