# Proof on QoreChain (testnet `qorechain-diana`)

Every claim of the demo, with the transaction that proves it. Explorer: <https://dashboard.qorechain.io/explorer>.
Anyone can re-check a job from public data only: `GET /api/jobs/:id` (or the judge page) → `recheck()` from `@coherence/verdict`.

**Status (1 Dec 2026, 12:40 Paris): the whole flow ran on `qorechain-diana`, rollup `coherence-diana`** (qledger-v1, optimistic, 1 h challenge window). Every transaction is hybrid-signed (secp256k1 + ML-DSA-87) and listed in the journal below. Re-run the read-only checks with `node scripts/diana-readcheck.ts coherence-diana`.

## The six track requirements

| Requirement | What happened on diana | Transactions |
|---|---|---|
| ML-DSA-signed batches | Batch 0 (both jobs, 28 inbox entries) and batch 1 (a withdrawal) submitted with anchors signed by the creator's ML-DSA-87 key; both **finalized** after the 1 h window | [batch 0](https://dashboard.qorechain.io/explorer/tx/496BCAF799D9C52645A54D6B99BF8EBF86E0D9A7EAA7A4EFA140158B0A6F6C7D), [batch 1](https://dashboard.qorechain.io/explorer/tx/DD1A99449CE6222001D5D99056E347C6ADA4EF12FF52FCA17B9F512CA1850897) |
| Withdrawal | Honest Q withdrew 10 QOR on L2; once batch 1 was final, `executeWithdrawal` with its Merkle proof paid it on QoreChain. **The same withdrawal again was refused by the chain** ("withdrawal already executed") | [L2 withdrawal](https://dashboard.qorechain.io/explorer/tx/B408DE83D73A9A2B92A0E0ED84B9D7CD1A4C5280735AE665ADC88B0893BD3A19), [payout on QoreChain](https://dashboard.qorechain.io/explorer/tx/74FF44005717F2E6FD8BF3C7BCB9040E7EE1D5E0BAAFBE8746D3BAAB7C8651A5) |
| Verified settlement receipt | `buildSettlementReceipt` for batch 1 → `verifySettlementReceipt` against the chain: **VALID**; the same receipt with one digit of the state root changed: **NOT VALID** | read-only (`node apps/api/src/cli.ts receipt 1`) |
| Watchtower | **Trap verdicts** signed with ML-DSA-87: Honest Q 682/844/784 of 1,000 → pay, Lazy Q 0/0/1 → slash, with public reveals. **Fraud proof:** batch 2 published with a wrong state root; the watchtower re-executed it and challenged; **QoreChain rejected batch 2 and slashed the operator's 1,000 QOR bond** (500 to the watchtower) | verdicts [Honest Q](https://dashboard.qorechain.io/explorer/tx/5684850CE0E5BC3871D6138B75EB936DF3A2C70809EE77BABB14BFB367CF8E78), [Lazy Q](https://dashboard.qorechain.io/explorer/tx/15E067CC2965D4B02FB76C2F159D38CD94AEBB6CA50B3DB701CA94481D4D1620); [wrong batch 2](https://dashboard.qorechain.io/explorer/tx/1F9FB3842D34E12D386E9A4B7A38D7495A31DB43DB03C97D679E88491BD73074), [challenge](https://dashboard.qorechain.io/explorer/tx/5B69550941EBFB177C2D6AB0405FA47E2B184B486752F790A816A0C7297BE1A8) |
| ML-KEM data protection | ML-KEM-1024 keys registered for the 4 actors; circuits (`job.open`), traps (`job.traps`) and counts (`job.result`) were posted only as ML-KEM-1024 envelopes | keys [watchtower](https://dashboard.qorechain.io/explorer/tx/EDB70E5FF459DA73BA22247652AE7CEC654C5854538A0AAB5A9727A917D4D48A), [lab](https://dashboard.qorechain.io/explorer/tx/1E1B68D371161C6DEB201C2C6441A84152F8C8BD3880274766EB9A668553D610), [honest-q](https://dashboard.qorechain.io/explorer/tx/2434DF69F2CA2CCACD8D4C62EA5AD5ECA21506CA8FE79022AA915E3704F25AF9), [lazy-q](https://dashboard.qorechain.io/explorer/tx/B1EE8CBE6D191684A1E4D2B9912C1F7D27A527DC95E35DBD34F3F6AC233665A7); sealed [job.open](https://dashboard.qorechain.io/explorer/tx/CA52AEB03B61325B42164E23AF77678B40E2BD5D31D2BBEA969DFEB944885299), [job.traps](https://dashboard.qorechain.io/explorer/tx/616CF464BAEAF6D4F9B938AC710201D479DE3B045D43AE8BED7E7981FB9EBBE4), [job.result (1/6)](https://dashboard.qorechain.io/explorer/tx/FD9F2DC5528987747903E0E27A328FED1F2313A052C4AAD82F48127B88AF0CA1) |
| Bonus: verdicts checked on the EVM | `VerdictRegistry` ([`packages/registry`](../packages/registry)) at `0x55a906e5721a3efaf3d215b842b6b94a7523b725` on the diana EVM (chain id 9800): it rebuilds the signed bytes from the verdict's numbers, **re-counts the traps**, and checks the watchtower's ML-DSA-87 signature with the **`pqcVerify` precompile**. Both real verdicts recorded. Simulated forgeries refused: Lazy Q's verdict turned into a pay → `InconsistentVerdict`; its traps inflated to 900 hits → `BadSignature` | [deploy](https://dashboard.qorechain.io/explorer/tx/0x3d5f7c0fe94ca0e2da9d4dab95e74f537f488ac0796c03fbf3e33cded41836d5), [Honest Q pay](https://dashboard.qorechain.io/explorer/tx/0x3eeb918d0a6020fc5e41668202df5995f86192582a37ad65b025319338d5d11e), [Lazy Q slash](https://dashboard.qorechain.io/explorer/tx/0x32ad31e40a226cde918694ad27d7b7bd918adca1fd62aa92f91f45080964734a) |
| Bonus: a real quantum computer | IBM job `dc7hbeanj2vs73dogjkg` on **`ibm_kingston`** (IBM Heron r2, 156 qubits; IBM's own record: created 18:45:13 UTC, running 18:45:15, finished 18:45:21, 4 s of QPU time). The 8 circuits ran on real hardware; the hidden traps got **769, 893 and 824** right out of 1,000. The run is in [`diana/ibm-kingston-run.json`](diana/ibm-kingston-run.json): circuits, traps and counts. Replayed as Honest Q's answers in a real job on diana (job `80cb67fa…`): the watchtower judged it **pay**, the escrow paid Honest Q, it was batched, and the verdict was recorded by `VerdictRegistry`. **Check it yourself:** `node scripts/ibm-proof.ts` (no key) shows that the job on chain used exactly this run. The trap commitment posted before the job, the provider's signed result root, the watchtower's signed scores and its public reveal all match the published file; changing a single count fails 3 checks. IBM does not sign its results, so the rest rests on IBM's job record: the metadata in the file, and **screenshots of the job page and of the three traps** in [`ibm/`](ibm/README.md) (769 on `0xdc6`, 893 on `0xa28`, 824 on `0x0f9`, as in the verdict) | [job.open](https://dashboard.qorechain.io/explorer/tx/06AEA35BC6320E00F8DE8997CBC6A7EA5A8C6E4192120B3CC2A072297F375263), [verdict](https://dashboard.qorechain.io/explorer/tx/9FC89550346319903FBCFCF3FB02385D2085B52E34FE795E4F1A181E1723145F), [escrow → Honest Q](https://dashboard.qorechain.io/explorer/tx/10287A727C680E7F0DF1DDA453AE1B4D71F4ACC6D98E65B1E84EA037820500FC), [batch 4](https://dashboard.qorechain.io/explorer/tx/1EC104CEADCD9F48DA4DCDAD8DFB6AB464A11F3F45241D074E1384A56536CF87), [EVM record](https://dashboard.qorechain.io/explorer/tx/0x8921f18eee992ba852fc7acdbf0bb5e8c606a7ec181d8ab484af65b76f5cf038) |
| Threat model | [`threat-model.md`](threat-model.md) | — |

**Money on L2 (escrow, qledger-v1 transfers):** lab pays Honest Q's price [5 QOR](https://dashboard.qorechain.io/explorer/tx/C3FACF0E253CD201936498E4754BF8CF62F5DFC610F5DED0133897AE90DB2A23), Honest Q bonds [5 QOR](https://dashboard.qorechain.io/explorer/tx/75D542CBBD9A6AF025A8974C58BC5F326A1FB6C8C7C2F14808B462D265403231), escrow pays Honest Q [10 QOR](https://dashboard.qorechain.io/explorer/tx/ACEE33070B80B4979A83C2C0D6316740A8DB988C79EAD0D2191E908981B4C4AB); Lazy Q's escrow goes to the lab [9 QOR](https://dashboard.qorechain.io/explorer/tx/9ACE9AFAFB1113C993540D4D6923F8AAB0635D65E6CADB952DDA5408BEA7FC82).

**Live from the Lab (1 Dec, 16:30 Paris):** a job sent through the lab API in "try to cheat" mode. Lazy Q really ran circuits 0, 1 and 2 and made up the rest. The traps were 0, 1 and 6: it hit the first two (756 and 827 of 1,000) and missed trap 6 (1 of 1,000), so it was **slashed** [verdict](https://dashboard.qorechain.io/explorer/tx/E1642DF5F02E3A7CC8878F5DF35B5B8FEF83C9541EEED763DD0808254682842E) and its escrow went to the lab [9 QOR](https://dashboard.qorechain.io/explorer/tx/9F88EC22D84983483430B51DFBE24AD93EE8AD4513BFD082C723D9BC583AD4C8); 76 s from the first transaction to batch [2](https://dashboard.qorechain.io/explorer/tx/52ED67949208EE3BAA33C639E4AA57FEDDEEA1FCC9D06713454B53E06EB02AF5). Full hashes in the journal below.

## How to reproduce

```sh
pnpm install && (cd quantum && uv sync)
node scripts/init-accounts.mjs                      # testnet accounts in state/ (git-ignored)
node scripts/fund.mjs lab watchtower 10             # move faucet QOR between accounts (no argument: balances)
node apps/api/src/cli.ts keys                       # ML-KEM-1024 keys (no rollup needed; setup does it too)
export QORE_MODE=diana QORE_ROLLUP_ID=coherence-<suffix>
node apps/api/src/cli.ts setup                      # rollup, bond, ML-KEM keys, deposits, providers
node apps/api/src/cli.ts job honest-q               # paid
node apps/api/src/cli.ts job lazy-q                 # slashed, bond to the lab
node apps/api/src/cli.ts batch
node apps/api/src/cli.ts withdraw honest-q 10 && node apps/api/src/cli.ts batch
# one hour later
node apps/api/src/cli.ts payout <batch> && node apps/api/src/cli.ts receipt <batch>
node apps/api/src/cli.ts batch --tamper && node apps/api/src/cli.ts watch
```

## Journal

Appended automatically by the CLI on `QORE_MODE=diana` (newest last).

| Time (UTC) | Step | Block | Transaction |
|---|---|---|---|
| 2026-12-01 09:23 | fund: lab -> honest-q 15 QOR | 11079771 | [6FCFC0EA449B…](https://dashboard.qorechain.io/explorer/tx/6FCFC0EA449BD2A648D335C625D8DB427393F06B0B10A5715BFD7AA37E955890) |
| 2026-12-01 09:23 | fund: lab -> lazy-q 15 QOR | 11079778 | [D284E94BB705…](https://dashboard.qorechain.io/explorer/tx/D284E94BB705789C1C37948C304FB0E8B2F541AC236BA493824531F8112BC93C) |
| 2026-12-01 09:23 | fund: lab -> watchtower 10 QOR | 11079782 | [62E514B0F731…](https://dashboard.qorechain.io/explorer/tx/62E514B0F73161A181B6C49F0C26EE1C2AA8502964D13C77F06185562BDBC3BF) |
| 2026-12-01 09:42 | fund: lab -> qor1ja7vvhdn980egjff8rga3zqrhc42l0s7xyn25l 5 QOR | 11080526 | [FDD009B0B629…](https://dashboard.qorechain.io/explorer/tx/FDD009B0B6297F691C5CE0AD5EDDC2920EBCABCFCE6BCA484C01FA40D443E9BB) |
| 2026-12-01 10:08 | registerKemKey (ML-KEM-1024) watchtower | 11081625 | [EDB70E5FF459…](https://dashboard.qorechain.io/explorer/tx/EDB70E5FF459DA73BA22247652AE7CEC654C5854538A0AAB5A9727A917D4D48A) |
| 2026-12-01 10:09 | registerKemKey (ML-KEM-1024) lab | 11081628 | [1E1B68D37116…](https://dashboard.qorechain.io/explorer/tx/1E1B68D371161C6DEB201C2C6441A84152F8C8BD3880274766EB9A668553D610) |
| 2026-12-01 10:09 | registerKemKey (ML-KEM-1024) honest-q | 11081632 | [2434DF69F2CA…](https://dashboard.qorechain.io/explorer/tx/2434DF69F2CA2CCACD8D4C62EA5AD5ECA21506CA8FE79022AA915E3704F25AF9) |
| 2026-12-01 10:09 | registerKemKey (ML-KEM-1024) lazy-q | 11081637 | [B1EE8CBE6D19…](https://dashboard.qorechain.io/explorer/tx/B1EE8CBE6D191684A1E4D2B9912C1F7D27A527DC95E35DBD34F3F6AC233665A7) |
| 2026-12-01 10:30 | createRollup by operator | 11082514 | [4980AAFCA80A…](https://dashboard.qorechain.io/explorer/tx/4980AAFCA80A0E95640E6EF9D13B9E8A2789DF0ABE1B13B0107B73654DB4959C) |
| 2026-12-01 10:30 | bond by operator | 11082516 | [47A3F3537AFB…](https://dashboard.qorechain.io/explorer/tx/47A3F3537AFBD8E7680D0BE131263955B28ACC265CF1F3D29830D417AB94310E) |
| 2026-12-01 10:30 | deposit by lab | 11082518 | [46837354EF39…](https://dashboard.qorechain.io/explorer/tx/46837354EF39B733444B1E5D6EDD967F7508A57D52D4B5D11455E662DA172A9F) |
| 2026-12-01 10:30 | deposit by honest-q | 11082521 | [1DB367AF61C7…](https://dashboard.qorechain.io/explorer/tx/1DB367AF61C716390B5A4877336F3366808E52B9E83970D6083A2F518BFCC2C9) |
| 2026-12-01 10:30 | deposit by lazy-q | 11082523 | [0F0E563CD5B7…](https://dashboard.qorechain.io/explorer/tx/0F0E563CD5B7C8CE1B800D48A9EF02FFCB0005F8852BFCDA5546897C33997B30) |
| 2026-12-01 10:30 | post provider.register | 11082525 | [F30CCC0653C4…](https://dashboard.qorechain.io/explorer/tx/F30CCC0653C4BF39EAA83D7CD263693A8D6F050E39F772D3470815D12ADDF5BA) |
| 2026-12-01 10:30 | post provider.register | 11082527 | [BDB5734E0A83…](https://dashboard.qorechain.io/explorer/tx/BDB5734E0A83EC72CB8D6C9776437D04A19B1056962261BF43574F1FF9F75123) |
| 2026-12-01 10:31 | post chunk 1/1 | 11082530 | [CA52AEB03B61…](https://dashboard.qorechain.io/explorer/tx/CA52AEB03B61325B42164E23AF77678B40E2BD5D31D2BBEA969DFEB944885299) |
| 2026-12-01 10:31 | qledger transfer 5 QOR | 11082533 | [C3FACF0E253C…](https://dashboard.qorechain.io/explorer/tx/C3FACF0E253CD201936498E4754BF8CF62F5DFC610F5DED0133897AE90DB2A23) |
| 2026-12-01 10:31 | post job.traps 70c85388 | 11082535 | [616CF464BAEA…](https://dashboard.qorechain.io/explorer/tx/616CF464BAEAF6D4F9B938AC710201D479DE3B045D43AE8BED7E7981FB9EBBE4) |
| 2026-12-01 10:31 | qledger transfer 5 QOR | 11082537 | [75D542CBBD9A…](https://dashboard.qorechain.io/explorer/tx/75D542CBBD9A6AF025A8974C58BC5F326A1FB6C8C7C2F14808B462D265403231) |
| 2026-12-01 10:31 | post chunk 1/2 | 11082552 | [07DE7F7EFE19…](https://dashboard.qorechain.io/explorer/tx/07DE7F7EFE1911F34D35C28D1716302276201AE9E7DAEA273086DC507441665D) |
| 2026-12-01 10:31 | post chunk 2/2 | 11082554 | [4FBDA3F9E7B2…](https://dashboard.qorechain.io/explorer/tx/4FBDA3F9E7B261924FE8462D183B4739FC8688CC1F15F0E6E74362EC1F5EAFDE) |
| 2026-12-01 10:31 | post chunk 1/1 | 11082557 | [5684850CE0E5…](https://dashboard.qorechain.io/explorer/tx/5684850CE0E5BC3871D6138B75EB936DF3A2C70809EE77BABB14BFB367CF8E78) |
| 2026-12-01 10:31 | post job.reveal 70c85388 | 11082559 | [FF87ED6A8B54…](https://dashboard.qorechain.io/explorer/tx/FF87ED6A8B548507DDB2304122BC9EC209EFEA41AFE50310B3ACFCD18033403C) |
| 2026-12-01 10:31 | qledger transfer 10 QOR | 11082561 | [ACEE33070B80…](https://dashboard.qorechain.io/explorer/tx/ACEE33070B80B4979A83C2C0D6316740A8DB988C79EAD0D2191E908981B4C4AB) |
| 2026-12-01 10:31 | post chunk 1/1 | 11082565 | [A605CF4421DA…](https://dashboard.qorechain.io/explorer/tx/A605CF4421DA52E86C6AA7C9633CFBC3FA5917E7FAE231D26C52FB6BC4087F2B) |
| 2026-12-01 10:31 | qledger transfer 4 QOR | 11082567 | [64305C531285…](https://dashboard.qorechain.io/explorer/tx/64305C531285D0A055B6510A8D9E19E4CF3D3B1CD8FC8787A0BB54B6FA051B0B) |
| 2026-12-01 10:32 | post job.traps 2e0c8c47 | 11082569 | [C26E6CDE7475…](https://dashboard.qorechain.io/explorer/tx/C26E6CDE747543FB26C43F67CFB94155438E55D5C54C3D4ABED8FC3FF095EC8F) |
| 2026-12-01 10:32 | qledger transfer 5 QOR | 11082572 | [114BE61B4F27…](https://dashboard.qorechain.io/explorer/tx/114BE61B4F277330D0CC9F02155F2C56433D3DE46C4B58D85804E50F29C3E9E0) |
| 2026-12-01 10:32 | post chunk 1/6 | 11082576 | [FD9F2DC55289…](https://dashboard.qorechain.io/explorer/tx/FD9F2DC5528987747903E0E27A328FED1F2313A052C4AAD82F48127B88AF0CA1) |
| 2026-12-01 10:32 | post chunk 2/6 | 11082578 | [EF0C03AEB284…](https://dashboard.qorechain.io/explorer/tx/EF0C03AEB28420294873D7E618157FD7049FA1E92575C7D122B03E0600B9E54D) |
| 2026-12-01 10:32 | post chunk 3/6 | 11082580 | [0EADC1E685CE…](https://dashboard.qorechain.io/explorer/tx/0EADC1E685CE6CC8845394684A8E376F70171481A76B8F6BE55C20A284C58A59) |
| 2026-12-01 10:32 | post chunk 4/6 | 11082582 | [44A8C647E6E5…](https://dashboard.qorechain.io/explorer/tx/44A8C647E6E5909C04341C06B723B9D5FAAEC4056BDC726D07DF9FF7FB502DC6) |
| 2026-12-01 10:32 | post chunk 5/6 | 11082584 | [128201CB2926…](https://dashboard.qorechain.io/explorer/tx/128201CB292605A5C4D594C9F04B3E6CDD551470EEAF76DBBC5B1E8A84862E94) |
| 2026-12-01 10:32 | post chunk 6/6 | 11082586 | [4BA56EE06483…](https://dashboard.qorechain.io/explorer/tx/4BA56EE064831D9EFE17B319FEA98F91FB288C9732532A072E81B75814C9DD10) |
| 2026-12-01 10:32 | post chunk 1/1 | 11082589 | [15E067CC2965…](https://dashboard.qorechain.io/explorer/tx/15E067CC2965D4B02FB76C2F159D38CD94AEBB6CA50B3DB701CA94481D4D1620) |
| 2026-12-01 10:32 | post chunk 1/2 | 11082591 | [4EFC057EC4B2…](https://dashboard.qorechain.io/explorer/tx/4EFC057EC4B2CCC8719C7C6CEF182B2BA09670A6674F01BF1A025A01EAD5E500) |
| 2026-12-01 10:32 | post chunk 2/2 | 11082593 | [B98756D208A4…](https://dashboard.qorechain.io/explorer/tx/B98756D208A49495D00F373657564D201004601BD692397E1D3B6EE47CECD205) |
| 2026-12-01 10:32 | qledger transfer 9 QOR | 11082596 | [9ACE9AFAFB11…](https://dashboard.qorechain.io/explorer/tx/9ACE9AFAFB1113C993540D4D6923F8AAB0635D65E6CADB952DDA5408BEA7FC82) |
| 2026-12-01 10:32 | submitBatch by operator | 11082599 | [496BCAF799D9…](https://dashboard.qorechain.io/explorer/tx/496BCAF799D9C52645A54D6B99BF8EBF86E0D9A7EAA7A4EFA140158B0A6F6C7D) |
| 2026-12-01 10:32 | qledger withdraw to qor12q56rj4z… 10 QOR | 11082601 | [B408DE83D73A…](https://dashboard.qorechain.io/explorer/tx/B408DE83D73A9A2B92A0E0ED84B9D7CD1A4C5280735AE665ADC88B0893BD3A19) |
| 2026-12-01 10:32 | submitBatch by operator | 11082604 | [DD1A99449CE6…](https://dashboard.qorechain.io/explorer/tx/DD1A99449CE6222001D5D99056E347C6ADA4EF12FF52FCA17B9F512CA1850897) |
| 2026-12-01 10:32 | qledger withdraw to qor18pelrap7… 1 QOR | 11082606 | [9A454F8C11C8…](https://dashboard.qorechain.io/explorer/tx/9A454F8C11C8E42DF1A73B281F7DC2637F07CC843C98C8913D07272785B17AFB) |
| 2026-12-01 10:33 | submitBatch by operator | 11082609 | [1F9FB3842D34…](https://dashboard.qorechain.io/explorer/tx/1F9FB3842D34E12D386E9A4B7A38D7495A31DB43DB03C97D679E88491BD73074) |
| 2026-12-01 10:33 | challenge by watchtower | 11082612 | [5B69550941EB…](https://dashboard.qorechain.io/explorer/tx/5B69550941EBFB177C2D6AB0405FA47E2B184B486752F790A816A0C7297BE1A8) |
| 2026-12-01 11:36 | withdraw by operator | 11085192 | [74FF44005717…](https://dashboard.qorechain.io/explorer/tx/74FF44005717F2E6FD8BF3C7BCB9040E7EE1D5E0BAAFBE8746D3BAAB7C8651A5) |
| 2026-12-01 14:10 | fund: operator -> qor1m949fnkmh96gnqp5xnhckt7an83d42crmf9y5e 20 QOR | 11091525 | [EEDD6FE2B4D6…](https://dashboard.qorechain.io/explorer/tx/EEDD6FE2B4D6D098121A5B12681BFBD6CD7DBA0F54EE96C284009ADDDAAE0E4D) |
| 2026-12-01 14:10 | registry: deployer registers its ML-DSA-87 key | 11091528 | [6E639F249275…](https://dashboard.qorechain.io/explorer/tx/6E639F249275018DCBDC768B1F43EC4D39F3B7D79D5DBC4E7D876F94BB082617) |
| 2026-12-01 14:10 | registry: EVM window opened (hybrid secp256k1 + ML-DSA-87) | 11091537 | [DC290A0168D3…](https://dashboard.qorechain.io/explorer/tx/DC290A0168D3209C9EEE01B50176D221D758CF15C83BCB32BA5BF849DF4B05D1) |
| 2026-12-01 14:11 | registry: VerdictRegistry deployed at 0x55a906e5721a3efaf3d215b842b6b94a7523b725 | 11091545 | [0x3d5f7c0fe9…](https://dashboard.qorechain.io/explorer/tx/0x3d5f7c0fe94ca0e2da9d4dab95e74f537f488ac0796c03fbf3e33cded41836d5) |
| 2026-12-01 14:11 | registry: verdict 70c85388 recorded on the EVM, pay (traps 682/844/784), ML-DSA-87 checked by pqcVerify | 11091555 | [0x3eeb918d0a…](https://dashboard.qorechain.io/explorer/tx/0x3eeb918d0a6020fc5e41668202df5995f86192582a37ad65b025319338d5d11e) |
| 2026-12-01 14:11 | registry: verdict 2e0c8c47 recorded on the EVM, slash (traps 0/0/1), ML-DSA-87 checked by pqcVerify | 11091556 | [0x32ad31e40a…](https://dashboard.qorechain.io/explorer/tx/0x32ad31e40a226cde918694ad27d7b7bd918adca1fd62aa92f91f45080964734a) |
| 2026-12-01 15:29 | fund: operator -> lazy-q 40 QOR | 11094769 | [B753F0C67876…](https://dashboard.qorechain.io/explorer/tx/B753F0C67876A33207C8EF8D765AB53A9D5251BF44AA780C09A0201E9AD07BD0) |
| 2026-12-01 15:29 | fund: operator -> honest-q 25 QOR | 11094773 | [659696965988…](https://dashboard.qorechain.io/explorer/tx/6596969659887A250CD558E8C78696392811887748DDF20B16057D32542B0670) |
| 2026-12-01 15:30 | fund: operator -> lab 25 QOR | 11094777 | [9FAFB59CFF6E…](https://dashboard.qorechain.io/explorer/tx/9FAFB59CFF6E5F86ED74CC1C9A70A9FA515D4BEA0B5980C82FB47023E568C5CD) |
| 2026-12-01 15:30 | bond by operator | 11094782 | [50921E3943B0…](https://dashboard.qorechain.io/explorer/tx/50921E3943B07C40149B1E698F1E069871A6D48C398D98EED46F2BF13FCE525D) |
| 2026-12-01 15:30 | lab live: deposit by lazy-q | 11094794 | [1BE7DB879452…](https://dashboard.qorechain.io/explorer/tx/1BE7DB87945233503AA70CEC0A87B26A113F6FA0214B141264024149964B89E4) |
| 2026-12-01 15:30 | lab live: post by lab | 11094801 | [3BBF5127E40D…](https://dashboard.qorechain.io/explorer/tx/3BBF5127E40D5567CD57E201D42170FB900FD97832AB7D0E9BD79BA6AF720EB2) |
| 2026-12-01 15:30 | lab live: post by lab | 11094804 | [7C1A43BCCF14…](https://dashboard.qorechain.io/explorer/tx/7C1A43BCCF14E2FAFB28F09B8E382A2A93BAD5A23C4581CB156001D426F7A587) |
| 2026-12-01 15:30 | lab live: post by lab | 11094806 | [8B5FA9ECE798…](https://dashboard.qorechain.io/explorer/tx/8B5FA9ECE798285FBAD3E3A2CBFC3EDE60EBBC2DBCC5F6A85B8FC7BDA93CB905) |
| 2026-12-01 15:30 | lab live: post by lazy-q | 11094809 | [0BCE0195D4B0…](https://dashboard.qorechain.io/explorer/tx/0BCE0195D4B0050C5330FEDF9B7FEC58DCF44428DC85FAA08A55B49741BEDE3A) |
| 2026-12-01 15:31 | lab live: post by lazy-q | 11094828 | [25652146B931…](https://dashboard.qorechain.io/explorer/tx/25652146B931114723D66510EC0FA469E3109EDC92E14F29FFDB44FB89287F5A) |
| 2026-12-01 15:31 | lab live: post by lazy-q | 11094830 | [F981F25719EF…](https://dashboard.qorechain.io/explorer/tx/F981F25719EFCED00213995A372A65A6679723390485FB8E7CF037C45222089D) |
| 2026-12-01 15:31 | lab live: post by lazy-q | 11094832 | [80935641CF96…](https://dashboard.qorechain.io/explorer/tx/80935641CF96E3EE870F7BDFD08616BBC79909C4BDB26ED6D5F2231F33F7C4EB) |
| 2026-12-01 15:31 | lab live: post by lazy-q | 11094834 | [A3B311718D0C…](https://dashboard.qorechain.io/explorer/tx/A3B311718D0CE8D123B959100556001BCBC1E04A501A570CE26B28832D05B74E) |
| 2026-12-01 15:31 | lab live: post by watchtower | 11094837 | [E1642DF5F02E…](https://dashboard.qorechain.io/explorer/tx/E1642DF5F02E3A7CC8878F5DF35B5B8FEF83C9541EEED763DD0808254682842E) |
| 2026-12-01 15:31 | lab live: post by watchtower | 11094840 | [CF1B084FA9EB…](https://dashboard.qorechain.io/explorer/tx/CF1B084FA9EBDDDD394C34EA48DDE2E3BE5DE148FD8C80D55B19C42E70D84E6A) |
| 2026-12-01 15:31 | lab live: post by watchtower | 11094842 | [9F88EC22D849…](https://dashboard.qorechain.io/explorer/tx/9F88EC22D84983483430B51DFBE24AD93EE8AD4513BFD082C723D9BC583AD4C8) |
| 2026-12-01 15:31 | lab live: submitBatch by operator | 11094846 | [52ED67949208…](https://dashboard.qorechain.io/explorer/tx/52ED67949208EE3BAA33C639E4AA57FEDDEEA1FCC9D06713454B53E06EB02AF5) |
| 2026-12-01 18:09 | lab live: post by lab | 11101313 | [D754643BC246…](https://dashboard.qorechain.io/explorer/tx/D754643BC246620D6E6F2598137F7898986B5E7506454C69C83928EE8316B342) |
| 2026-12-01 18:09 | lab live: post by lab | 11101316 | [E024A98C1653…](https://dashboard.qorechain.io/explorer/tx/E024A98C1653612E0E296604009C3E0A1831CB01043D14B181644C043B702F90) |
| 2026-12-01 18:09 | lab live: post by lab | 11101318 | [6BB43CAE6A19…](https://dashboard.qorechain.io/explorer/tx/6BB43CAE6A19668E20FE8BE876D7BDFBAA691A594C729593266971BBCAEA5A0F) |
| 2026-12-01 18:09 | lab live: post by lazy-q | 11101320 | [534F27B42E5B…](https://dashboard.qorechain.io/explorer/tx/534F27B42E5B7BBF99A67A23F19883731EA43E31A29CB96D5F06009C76D77DC2) |
| 2026-12-01 18:09 | lab live: post by lazy-q | 11101335 | [C8434B8D7879…](https://dashboard.qorechain.io/explorer/tx/C8434B8D787993AAD651D0FF556DCCF320A56AE774E4214926231375B9DF8D06) |
| 2026-12-01 18:09 | lab live: post by lazy-q | 11101337 | [7D6BD6AA8A92…](https://dashboard.qorechain.io/explorer/tx/7D6BD6AA8A92FB3E1016FB2D570994FA608F4D77EB589010A903AA6044E685F5) |
| 2026-12-01 18:10 | lab live: post by lazy-q | 11101340 | [40DB43274790…](https://dashboard.qorechain.io/explorer/tx/40DB432747904C94580D9EE665A820C2AC5D8DB65CDF837ACFCA2AFAB348B8ED) |
| 2026-12-01 18:10 | lab live: post by lazy-q | 11101342 | [634EC6E1E3F7…](https://dashboard.qorechain.io/explorer/tx/634EC6E1E3F7D14E12B88722CA2FA05E82D3BEBD197FFABB5ADDA98317373947) |
| 2026-12-01 18:10 | lab live: post by lazy-q | 11101344 | [A29BB479EFAF…](https://dashboard.qorechain.io/explorer/tx/A29BB479EFAFE355093CE5D9EFB42BEDC02789835BD5F5F72873AD4E81D45E68) |
| 2026-12-01 18:10 | lab live: post by watchtower | 11101347 | [9D772D611983…](https://dashboard.qorechain.io/explorer/tx/9D772D611983804E69434A11BCC38B5238D5D9D8F19A92093D22C466344BAC3B) |
| 2026-12-01 18:10 | lab live: post by watchtower | 11101349 | [96A0C2053165…](https://dashboard.qorechain.io/explorer/tx/96A0C20531659C11BE6CCB46B0CE4A7CC01D43BB36E1B2D56BA9ACABECD52DD8) |
| 2026-12-01 18:10 | lab live: post by watchtower | 11101351 | [E59CEE53D84D…](https://dashboard.qorechain.io/explorer/tx/E59CEE53D84DFE70A87BADBC1A240722B71FB3A38D1AC22E512041A4CFCA948F) |
| 2026-12-01 18:10 | lab live: post by watchtower | 11101354 | [D81449F8C263…](https://dashboard.qorechain.io/explorer/tx/D81449F8C2630BF3BA0541B5E9E46292B4CD5DB62A6096600F3665B024BF5363) |
| 2026-12-01 18:10 | lab live: submitBatch by operator | 11101357 | [9C0331742FFA…](https://dashboard.qorechain.io/explorer/tx/9C0331742FFAF1C42D3575A1678720B6B2E2F18DEFB7CA78C569F9F0A889A09B) |
| 2026-12-01 18:46 | deposit by lab | 11102843 | [1B2E4FE939EE…](https://dashboard.qorechain.io/explorer/tx/1B2E4FE939EE0ACEBEBA1B481EDD6F1F313D45782B45F8AAD42E2A38BEC3086D) |
| 2026-12-01 18:46 | deposit by honest-q | 11102846 | [414E2E112735…](https://dashboard.qorechain.io/explorer/tx/414E2E112735F132CBAC078A0E948296AA025FDC2E65CE2F9D529696D232FEC9) |
| 2026-12-01 18:46 | deposit by lazy-q | 11102848 | [A5A60E5BB9F3…](https://dashboard.qorechain.io/explorer/tx/A5A60E5BB9F3588C6777C1AEEF2E16A54FC74545D9472EA0B39E287AC78F29F5) |
| 2026-12-01 18:46 | post chunk 1/1 | 11102853 | [06AEA35BC632…](https://dashboard.qorechain.io/explorer/tx/06AEA35BC6320E00F8DE8997CBC6A7EA5A8C6E4192120B3CC2A072297F375263) |
| 2026-12-01 18:46 | qledger transfer 5 QOR | 11102855 | [742A72EB9BD8…](https://dashboard.qorechain.io/explorer/tx/742A72EB9BD8AE96D6AE397AB607B20D69D38E63ECDC003E17AFDA7F18F02AC6) |
| 2026-12-01 18:46 | post job.traps 80cb67fa | 11102858 | [68D32E24161C…](https://dashboard.qorechain.io/explorer/tx/68D32E24161CD40FB2336A1BA28944ECF01D4D934043AADE2113C3321ED68318) |
| 2026-12-01 18:47 | qledger transfer 5 QOR | 11102860 | [3DDC46B5290B…](https://dashboard.qorechain.io/explorer/tx/3DDC46B5290BD30DB24FD51517B273829C230C96460CEDA81D4F227A36AD4CA5) |
| 2026-12-01 18:47 | post chunk 1/2 | 11102863 | [28F6CC8BA364…](https://dashboard.qorechain.io/explorer/tx/28F6CC8BA364937B4BFEEA4630B5196A1482B3BB001B8089640AEA1F1BD628EB) |
| 2026-12-01 18:47 | post chunk 2/2 | 11102865 | [40095AB0DB1A…](https://dashboard.qorechain.io/explorer/tx/40095AB0DB1AEDA97CEB1C7E108DE13331DF83B1A39ED5016647F6EB93542A67) |
| 2026-12-01 18:47 | post chunk 1/1 | 11102868 | [9FC895503463…](https://dashboard.qorechain.io/explorer/tx/9FC89550346319903FBCFCF3FB02385D2085B52E34FE795E4F1A181E1723145F) |
| 2026-12-01 18:47 | post job.reveal 80cb67fa | 11102870 | [DC589CA97ABE…](https://dashboard.qorechain.io/explorer/tx/DC589CA97ABE447DF5919D98C61D09AD24378BC82CF18C78828AE7E457C11886) |
| 2026-12-01 18:47 | qledger transfer 10 QOR | 11102873 | [10287A727C68…](https://dashboard.qorechain.io/explorer/tx/10287A727C680E7F0DF1DDA453AE1B4D71F4ACC6D98E65B1E84EA037820500FC) |
| 2026-12-01 18:47 | submitBatch by operator | 11102878 | [1EC104CEADCD…](https://dashboard.qorechain.io/explorer/tx/1EC104CEADCD9F48DA4DCDAD8DFB6AB464A11F3F45241D074E1384A56536CF87) |
| 2026-12-01 18:47 | registry: EVM window opened (hybrid secp256k1 + ML-DSA-87) | 11102885 | [70F85A9B70D3…](https://dashboard.qorechain.io/explorer/tx/70F85A9B70D3AF896D9C427ACBF1A35BBCBC83A05A211D8E6292FA31B58901C1) |
| 2026-12-01 18:47 | registry: verdict af4c5380 recorded on the EVM, slash (traps 756/827/1), ML-DSA-87 checked by pqcVerify | 11102890 | [0x9fd37bcd32…](https://dashboard.qorechain.io/explorer/tx/0x9fd37bcd327b3b6c060fe3d26d778ac55b829db97527a6fce72ce0a3b9455683) |
| 2026-12-01 18:47 | registry: verdict 70fa0025 recorded on the EVM, slash (traps 0/0/0), ML-DSA-87 checked by pqcVerify | 11102891 | [0x5336511397…](https://dashboard.qorechain.io/explorer/tx/0x5336511397877f6fa303d975b80b69ae7deb2cf85038fcfbe7ba470eb64e9773) |
| 2026-12-01 18:47 | registry: verdict 80cb67fa recorded on the EVM, pay (traps 769/893/824), ML-DSA-87 checked by pqcVerify | 11102892 | [0x8921f18eee…](https://dashboard.qorechain.io/explorer/tx/0x8921f18eee992ba852fc7acdbf0bb5e8c606a7ec181d8ab484af65b76f5cf038) |
