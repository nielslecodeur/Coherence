# Coherence — pitch et parcours de démo (étape 4)

> Brouillon du 1er déc. 2026, 00:00 Paris. Fixe le périmètre : ce qui n'est pas dans ce parcours n'est pas construit.
> Les choix d'architecture (étape 6) sont listés à la fin : c'est Noé qui tranche.
>
> **Vérifié le 1er déc. au soir contre ce qui tourne vraiment** (Claude pour Niels) : chiffres remplacés par ceux mesurés sur `qorechain-diana`, scène du vrai job IBM marquée coupée. Ajouts depuis ce brouillon, à montrer : le **lab live** (un vrai job envoyé depuis la page Lab, dont un « essaie de tricher » condamné), la **simulation dans le navigateur** (PR #30) et le contrat **`VerdictRegistry`** (badge « Verified on the EVM »). Le script vidéo à jour suit.

## Le pitch

**En une phrase (pour le jury, en anglais) :**
> **Coherence lets a lab rent any quantum computer without handing over its circuits or taking the results on trust: circuits are sealed with ML-KEM, results are signed with ML-DSA, and hidden test circuits catch a provider that never ran the job.**

**L'analogie (test du juré non spécialiste) :** *un client mystère pour les ordinateurs quantiques.* On glisse des circuits pièges dont on connaît la réponse parmi les vrais ; un fournisseur qui triche rate les pièges et n'est pas payé.

**Accroche :** « Protect quantum circuits with the only cryptography that survives the machines they run on. »

**Le problème, en 3 lignes :**
1. Les labos (pharma, chimie, finance) louent déjà du temps sur des ordinateurs quantiques ; leurs circuits sont leur propriété intellectuelle.
2. Aujourd'hui ils les envoient en clair et **croient sur parole** le résultat : un ordinateur classique ne peut pas, en général, vérifier un calcul quantique.
3. Un circuit volé aujourd'hui reste lisible au Q-Day s'il a été chiffré en classique (« harvest now, decrypt later »).

**Ce que Coherence fait :**
1. **Scellé** : le circuit part chiffré en ML-KEM-1024 vers la clé du fournisseur enregistrée sur QoreChain. Le public et les récolteurs ne voient qu'un chiffré.
2. **Payé seulement si c'est vrai** : le client engage à l'avance, dans l'inbox du rollup, le hash de ses pièges (Bernstein-Vazirani, déguisés pour ressembler aux vrais : permutation aléatoire des qubits, paires de portes qui s'annulent). Le fournisseur renvoie des résultats signés ML-DSA-87. La watchtower compte les bonnes réponses sur les pièges : honnête → payé, tricheur → caution au client.
3. **Réglé sur QoreChain** : paiements, cautions et verdicts sont des lots signés ML-DSA-87 d'un rollup qledger-v1 ; chacun retire sur QoreChain avec une preuve de Merkle et un reçu de règlement que n'importe qui vérifie.
4. **Rejouable par tous** : une fois le job fini, les pièges sont révélés ; n'importe qui relance le comptage et retrouve le verdict.

**Le chiffre qui parle (mesuré sur diana) :** sur un piège de 12 qubits, un fournisseur honnête réussit **environ 80 %** des tirs même avec le bruit d'un processeur IBM (682, 844 et 784 sur 1 000) ; un tricheur qui renvoie du hasard, **0 à 1 sur 1 000** (le hasard pur tombe juste 1 fois sur 4 096). Seuil : 30 % sur chaque piège.

**Ce qu'on ne prétend pas (dit dans le README et en Q&A) :**
- le fournisseur voit les circuits (il doit les exécuter) : ML-KEM protège contre tous les autres ; les pièges sont déguisés par compilation aléatoire, ce qui rend la tricherie ciblée difficile, pas impossible ;
- les grands circuits ne sont vérifiés que statistiquement, par les pièges ;
- le verdict sur les pièges est rendu par la watchtower (voir décision D1) ; seule la fraude sur les soldes est sanctionnée par la chaîne elle-même. Le contrat `VerdictRegistry` refuse en plus, sur l'EVM, un verdict non signé ou que ses propres chiffres ne justifient pas, mais il ne déplace pas le séquestre.

## Le parcours de démo (vidéo de 3 min)

**Distribution :**
- **Lab** (client) : le labo, page web « Lab ».
- **Honest Q** : fournisseur honnête (simulateur bruité `FakeTorino`, et **un vrai job sur le processeur IBM `ibm_kingston`** : pièges 769 / 893 / 824, jugé « pay » sur diana).
- **Lazy Q** : fournisseur tricheur, renvoie des bits au hasard.
- **Watchtower** : vérifie les pièges et les lots.
- **Écran de droite** : l'explorateur QoreChain (dashboard.qorechain.io), toujours visible.

**Moment « wow » :** le compteur des pièges de Lazy Q s'arrête à **0 ou 1 bonne réponse sur 1 000**, loin sous la barre des 30 %, le paiement est refusé et sa caution part chez le client, visible sur l'explorateur ; puis on clique « Re-check » et le navigateur refait le comptage tout seul.

| Temps | Qui / écran | Action | Ce que ça montre (critère de la grille) |
|---|---|---|---|
| 0:00-0:15 | Titre | « You can't check a quantum computer's answer. Until now. » | Accroche |
| 0:15-0:35 | Lab | Le labo choisit Honest Q ; son circuit part **scellé** ; sur l'explorateur on ne voit qu'un chiffré ML-KEM et l'engagement des pièges | ML-KEM (PQ 20 %), inbox on-chain (tech 25 %) |
| 0:35-1:05 | Honest Q | Le job tourne (simulateur bruité) ; résultat signé ML-DSA-87 ; la watchtower compte : pièges **682 / 844 / 784** ✅ ; paiement libéré dans le lot suivant | Ça marche (25 %), ML-DSA |
| 1:05-1:45 | Lazy Q | Même job envoyé à Lazy Q, qui renvoie du hasard. Pièges **0 / 0 / 1** ❌ → verdict signé, paiement refusé, **caution de Lazy Q versée au labo** | **Moment wow** |
| 1:45-2:05 | Navigateur | « Re-check » : pièges révélés, le navigateur refait le comptage et retrouve 0 / 0 / 1 ; puis le reçu de règlement vérifié (un chiffre changé → NOT VALID) | Rejouable par tous, reçu (exigence) |
| 2:05-2:30 | Watchtower | L'opérateur du rollup publie un lot qui détourne le paiement : la watchtower rejoue l'inbox, prouve la fraude, **la chaîne rejette le lot et slashe le bond** | Watchtower + fraude imposée par la chaîne |
| 2:30-2:45 | Honest Q | Après la fenêtre (coupe d'1 h), Honest Q **retire ses gains sur QoreChain** avec la preuve de Merkle ; un 2e retrait identique est refusé | Retrait (exigence) |
| 2:45-3:00 | Fin | Le modèle de menaces en une ligne, tagline, lien du repo et de la page de vérification | Clarté (15 %) |

## Avant d'enregistrer
1. Les lots de chaque scène sont **finalisés à l'avance** (fenêtre d'1 h) : on filme le retrait sur un lot soumis au moins 1 h plus tôt.
2. Le vrai job IBM est fait (`ibm_kingston`, 1er déc. au soir) : la scène 0:35 montre ses résultats, rejoués comme réponses de Honest Q dans un vrai job diana.
3. Comptes de démo approvisionnés, explorateur ouvert sur le rollup, notifications coupées.
4. Les noms affichés sont neutres et fictifs (Lab, Honest Q, Lazy Q), jamais de vrais labos ni de vrais fournisseurs.

## Si quelque chose est lent
- Testnet lent ou batch pas finalisé : montrer le lot finalisé préparé la veille et sa transaction sur l'explorateur.
- Job IBM pas revenu : simulateur bruité `FakeTorino`, dit tel quel.
- Watchtower d'une autre équipe qui conteste avant la nôtre (ça arrive sur diana) : montrer le lot rejeté et notre preuve vérifiée localement.

## Parcours de 3 minutes pour un juge qui teste seul
1. Ouvrir la page publique : la liste des jobs, leurs verdicts, les liens explorateur.
2. Cliquer un job de Lazy Q → « Re-check » : le navigateur relit la chaîne et refait le comptage.
3. Ouvrir le reçu de règlement d'un lot et le vérifier.
4. Lire `docs/PROOF.md` : chaque transaction citée, avec son hash.

## À trancher à l'étape 6 (Noé possède l'architecture)
- **D1. Qui fait respecter le verdict des pièges ?**
  (a) la watchtower détient la clé du séquestre (simple, confiance dans la watchtower, écrit dans le modèle de menaces) ;
  (b) un contrat EVM QoreChain recalcule le comptage à partir des pièges révélés et vérifie la signature ML-DSA-87 du résultat avec `pqcVerify` (vraiment imposé, une brique de plus).
  *Ma recommandation : (a) pour la démo, (b) en premier dans l'ordre de coupe si on a le temps.*
- **D2. Où vivent les circuits et les résultats ?** Dans l'inbox du rollup (`postRollupData`, 128 Ko max par post) ou hors chaîne avec seulement leur hash dans l'inbox.
- **D3. Pièges :** combien par job, quelle taille (12 qubits ?), quel seuil (30 % ?), et comment on les déguise (compilation aléatoire).
- **D4. Découpage Dev A / Dev B** et propriété des fichiers (`team-rules.md` §1-2).
- **D5. Ordre de coupe** (proposition) : contrat EVM (b) → vrai job IBM → re-simulation des petits circuits → page juge → (jamais coupés : les 6 exigences, Lazy Q pris, retrait, reçu).

## Démo v2 (après le concours, audit du 5 déc., point 4)
Commencer par la preuve la plus difficile à feindre, finir par l'hypothèse de confiance.

| Temps | Écran | Action | Ce que ça montre |
|---|---|---|---|
| 0:00-0:30 | Reçu du batch 1 | « Verify against QoreChain » : VALID ; « Test with an altered state root » : NOT VALID | Ce que QoreChain apporte, vérifié par le navigateur du juré |
| 0:30-0:50 | PROOF.md / explorateur | Le lot forgé par l'opérateur, prouvé frauduleux par la watchtower, rejeté par la chaîne | Fraude imposée par la chaîne |
| 0:50-1:40 | Job Lazy Q, Re-check | Les pièges décident : Lazy Q 0 / 0 / 1 sur 1 000, sanction ; le navigateur refait le comptage | Pourquoi le labo paie ou non |
| 1:40-2:20 | `CoherenceEscrow` | Qui tient le séquestre : sur la version jugée, la watchtower ; avec le contrat, personne : une révélation falsifiée est refusée, la watchtower absente n'empêche pas le règlement | Où commence la confiance, et comment on l'enlève |
| 2:20-3:00 | `docs/experiments` | Ce que les pièges attrapent (le bruit) et ce qu'ils n'attrapent pas encore (un fournisseur qui examine les circuits), chiffres mesurés | Honnêteté sur la limite, prochaine étape |
