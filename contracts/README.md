# M07 · Model A on Simnet

[Replay Guard G1](contracts/replay-guard.clar) keeps the consumptions of [Settlement V1](contracts/settlement-v1.clar) and [Settlement V2](contracts/settlement-v2.clar). Changing the writer keeps the history and lets a pending offer run on its original contract. V2 is a second rehearsal implementation with the same ABI and another signed version. The issuer selects the destination when it creates the offer.

**Simnet only.** The council, guardian and deployment addresses correspond to known public test keys. G1 requires the local deployer. Before preparing a deployment, the test configuration and the domain must be replaced, the custodians verified and the hashes reviewed. Never fund these addresses or publish the auxiliary contracts.

## Reproduction

From the root, with Clarinet 4.3.0, Node 24 and the monorepo dependencies installed, run `pnpm contracts`. The command checks the original contracts with `clarinet check -d`, builds the protocol, runs [the matrix](../scripts/simnet.mjs) and compares the TypeScript–Clarity serialization. To open the original project, use `cd contracts` and `clarinet console -d`. Keep the [local plan](deployments/default.simnet-plan.yaml) that loads a test token at the principal the protocol expects.

The [manifest](simnet.json) pins sources, simulated network, actors, issuers, generations and hashes. The check fails if they change. After reviewing the changes and building the protocol, regenerate it deliberately with `node scripts/simnet.mjs --write-manifest` and review the diff. The hashes of the test copies differ from the originals.

## Settlement

1. The payer calls `settle(q, signature)` with the [SDK tuple](../packages/protocol/src/index.ts) and the issuer's RSV signature over Q. The contract requires a direct account, an effective sponsor, and valid network, asset, destination, version, G1, amount and terms. Q is SHA-256 of the consensus serialization. The issuer is identified by the hash of its compressed public key.
2. G1 uses `contract-caller` as the writer. It verifies the domain, the generation, the issuer, the state and the height limits. It inserts K = (operator, merchant, payId) only once, with Q, writer, generation and height. The payer and the sponsor are not part of K.
3. Settlement calls the token with the payer as origin and Q as memo. An error from the guard or the token, or an `(ok false)` response from the token, aborts the operation. The M08 observer will have to correlate consumption, transfer and canonical state before authorizing the delivery.
4. Query `get-consumption(key)`, `get-status`, `get-writer(writer, generation)`, `issuer-blocked(issuer)` and `check-writer(writer, generation, issuer, expiry)`. Historical reads stay available after a pause or a seal.

The server controls the UTC expiry of admission. Execution uses the Stacks height with an inclusive start A and an exclusive limit E. It requires E ≤ retirement R and height < R. The limit of 24 blocks from issuance and the sponsorship margin are applied outside the contract. The guard trusts reviewed writers. An arbitrary contract approved by the council could record a consumption without making the transfer.

## Administration and recovery

Administrative operations, except pause, need two direct approvals out of three members. They are two independent Clarity calls with the same arguments and revision, each signed by a different member. The first one returns `(ok false)` and the second one `(ok true)`. Query the final state. The vote expires after 24 blocks. Each executed change or pause invalidates the pending votes by increasing the revision.

| Operation | Effect |
|---|---|
| `schedule(rev, writer, generation, issuer, activation, retirement)` | One-time enablement per writer and generation. When the quorum is reached, at least 12 blocks must remain before activation. |
| `retire(rev, writer, generation, height)` | Brings the retirement forward. With height zero it revokes immediately once the quorum is complete. A registered generation is never scheduled again. |
| `pause()` | The guardian stops consumptions immediately. It keeps the history and the expiries. |
| `resume(rev)` | The council reopens the guard as long as it is not sealed. |
| `revoke-issuer(rev, issuer)` | Permanent block of the issuer in all its generations. |
| `seal(rev, target)` | Only while paused. It closes writes and sets a single successor irreversibly. Reserved for the isolated succession. |

**Scheduled rotation.** Register the new writer or key with a new generation. Wait for activation and the administrative confirmations. Switch issuance, keep the old route and set its retirement after covering every pending E. The council can shorten the window in an emergency. The guard does not know about pending private offers, so the operator must check their expiries.

**Rollback.** Stop new V2 offers. If V1 is still enabled, use it for new purchases. If it was retired, authorize a different generation and get new signatures. Do not modify offers in progress or delete K. After a compromise, pause and revoke before resuming. Read the history to reconcile the payments included before the intervention.

**Exceptional succession.** The matrix creates a temporary G2 copy with a [mandatory prior read](fixtures/predecessor.clar). G2 requires G1 to identify it as its successor, and it shares the domain. It also verifies the issuers blocked in G1. The [fault injection](fixtures/history.clar) proves that a failed read does not enable another write. The rehearsal covers a single hop. After G1 is sealed, every recovery must move forward on G2.

## Costs and scope

[Reproducible results](../evidence/m1/m07-simnet.log) with Clarity 3 and epoch 3.1. The limits are read from Clarinet. The local regression threshold was set at less than 5% per dimension and measured call, subject to review before testnet.

| Operation | Runtime | Reads | Bytes read | Writes | Bytes written |
|---|---:|---:|---:|---:|---:|
| V1 payment on G1 | 370932 | 21 | 10706 | 3 | 285 |
| V2 payment on G1 | 377529 | 21 | 10706 | 3 | 285 |
| V2 payment on G2 with historical query | 416610 | 39 | 31989 | 3 | 290 |

The local console does not expose a configurable sponsor. The test proves that both originals reject a missing [tx-sponsor?](https://docs.stacks.co/reference/clarity/keywords). For the success tests, a temporary copy replaces only that read with a fixed principal. The [simulated token](fixtures/sbtc-token.clar) uses real fungible transfers of the VM and induced failures. The costs correspond to this environment and cannot be used to calculate the final fee in STX.

Full transactions are signed offline with Stacks.js, and an altered postcondition is rejected in the verifier. The recorded txIds are local. Native sponsored transactions with the real token came later on testnet, in the Strict payments [Managed](../evidence/m1/m09-strict-managed.json) and [BYOS](../evidence/m1/m09-strict-byos.json). A postcondition reversion has not been tested on a node. The [local M08 integration](../docs/strict-http.md) covers the SDK, the sponsor, the observer and the delivery.
