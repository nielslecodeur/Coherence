# Frictions avec les outils QoreChain (pour le feedback DX)

- 30/11 : le RDK sur npm est en 0.9.0, le repo en 0.9.1 (19/11).
- 30/11 : `fetchQledgerEntries` échoue sur les rollups anciens (« the chain no longer holds the accumulator ») : l'historique est élagué, un vérifieur doit partir d'un checkpoint.
- 01/12 : `QLEDGER_MAX_POST_BYTES` = 6 Kio dans le RDK 0.9.0 (`decodeQledgerFraudProof` refuse toute entrée plus grosse), alors que la doc parle de 128 Ko pour `postRollupData`. Un lot qui contient un post > 6 Kio ne peut donc pas être contesté : on découpe nos posts en morceaux ≤ 6 Kio.
