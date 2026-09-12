# Evidence

Recorded runs against the deployed contract on StudioNet, committed so the
claims in the main README can be checked without running anything.

A script that *could* produce evidence is not evidence. These are the
outputs: real transaction hashes, real balances either side of every step,
and the contract's own accounting reads.

| File | What it records |
|---|---|
| [rejected-claims-studionet.md](rejected-claims-studionet.md) | All eight ways a claim can be refused, each with the finalized hash, execution result, claimant and contract balances before and after, and the accounting reads. Then the credited refunds are collected and the wallet's balance is checked. |
| [claim-to-withdrawal-studionet.md](claim-to-withdrawal-studionet.md) | The full accepted path: file, adjudicate, withdraw, with the contract's held and owed figures at every step. |
| [dispute-uniqueness-studionet.md](dispute-uniqueness-studionet.md) | Two different wallets filing the identical package and commit pair. The first files it; the second is refused and has its stake credited back. |
| [rejected-claims-studionet.json](rejected-claims-studionet.json) | The same rejection data, machine readable, with every figure in atto. |

## Regenerating

Both files are written by the scripts that produce them, against whatever
contract `src/lib/deployment.json` points at:

```bash
npm run demonstrate:refunds
```

```bash
npm run demonstrate
```

```bash
npm run demonstrate:uniqueness
```

Each run spends real testnet GEN and appends new transactions, so the
balances in a fresh run will differ from the ones recorded here. What should
not differ is the invariant: a refused claim never keeps the caller's value,
and the contract never owes more than it holds.

## What to look for

**In the rejection evidence.** Every row executes `SUCCESS`, because a
rejection is data rather than a revert, and a revert would keep the value.
The contract's balance rises by exactly the attached amount and `owed` rises
by the same, so the refund is an obligation the moment it is recorded. The
bond ledger does not move at all. At the end the claimant's wallet balance
rises by exactly what was owed, which is the only thing that proves a refund
actually happened.

**In the claim-to-withdrawal evidence.** The contract's held figure is
identical before and after adjudication. Settlement moves value between two
internal owners; it never creates any. The claim itself is a real breach of
this project's own published policy, filed by an account that is not the
maintainer, and the verdict cites the clause and the exact change.
