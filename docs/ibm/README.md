# The IBM run: evidence

A Coherence job ran on **IBM's `ibm_kingston`** quantum processor (IBM Heron r2, 156 qubits) on 1 December 2026. The screenshots below are from IBM Quantum Platform, taken on the job's own page. The account holder's name is blurred; nothing else is edited.

## The job, as IBM records it

![IBM job dc7hbeanj2vs73dogjkg on ibm_kingston: Completed, 8 items, 4 s on the QPU](job-dc7hbeanj2vs73dogjkg.png)

Job `dc7hbeanj2vs73dogjkg`, quantum computer `ibm_kingston`, 8 items (our 8 circuits), status Completed. It was created at 7:45 PM Paris time (18:45 UTC), spent 1 s pending, and used **4 s on the QPU**. The same record is in [`../diana/ibm-kingston-run.json`](../diana/ibm-kingston-run.json) (`ibm` field), fetched from IBM's API.

## The three hidden traps, as IBM measured them

Each trap is a Bernstein-Vazirani circuit with a secret 12-bit answer. IBM shows outcomes in hexadecimal.

| IBM item | Our circuit | Secret answer | IBM's tallest bar | In the verdict on diana |
|---|---|---|---|---|
| 3 | C2 | `110111000110` = `0xdc6` | **769** | 769 |
| 5 | C4 | `101000101000` = `0xa28` | **893** | 893 |
| 7 | C6 | `000011111001` = `0x0f9` | **824** | 824 |

![Item 3 (trap C2): 769 of 1,000 shots on 0xdc6](trap-c2-0xdc6-769.png)
![Item 5 (trap C4): 893 of 1,000 shots on 0xa28](trap-c4-0xa28-893.png)
![Item 7 (trap C6): 824 of 1,000 shots on 0x0f9](trap-c6-0x0f9-824.png)

## The chain of evidence

1. **IBM's page**: these screenshots, the job ID and the per-circuit counts.
2. **The published run** [`../diana/ibm-kingston-run.json`](../diana/ibm-kingston-run.json): the same job ID, the same counts, and IBM's metadata.
3. **The job signed on qorechain-diana** (job `80cb67fa…`). `node scripts/ibm-proof.ts` checks, with no key, that the trap commitment, the provider's ML-DSA-87-signed result root, the watchtower's signed scores and its public reveal all match the published run. One shot changed fails 3 checks.
4. **The EVM**: `VerdictRegistry` recorded that verdict (pay, lowest trap 76.9 %) after re-counting the traps and checking the watchtower's signature with `pqcVerify`.

**The limit:** IBM does not sign its results, so step 1 rests on IBM's job page. Everything after it is checked by code. The IBM counts were replayed as Honest Q's answers in the diana job; no provider was answering live from the hardware.
