# Claim-to-withdrawal evidence, StudioNet

Produced by `npm run demonstrate`. Every hash below is a real transaction,
checkable on the explorer. All amounts are GEN.

- Network: StudioNet (chain 61999)
- Contract: `0x0F1cc9D90d68869eaA4D021389520d371c3Fe4e7`
- Claimant: `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`
- Recorded: 2026-09-09T13:59:50.656Z

## 1. A refused claim moves nothing

- tx: `0x3680b80a53d5321a935bfbe11c166b901cae7f14b52baecf4e54e5bc49d84ed7`
- contract balance: 1.170000 → 1.175000
- owed: 1.170000 → 1.175000
- solvent after: true

## 2. An upheld claim, paid out and withdrawn

The claim is a real breach of this contract's own published policy, filed
by an account that is not the maintainer. The contract fetches the diff
from GitHub itself.

- base commit: `e472988`
- head commit: `2207354`

| Step | Transaction | Contract held | Owed | Solvent |
|---|---|---|---|---|
| file claim | `0x86993b0bc7bfa42257e9e8ccb49551cba90e8bcfd8d70d4fc4f55e239ae5c5e5` | 1.180000 | 1.180000 | true |
| adjudicate | `0xcb16bab5000e0115aaf0eb4d299205b48868d28669cc5af6b143dd5884a81891` | 1.180000 | 1.180000 | true |
| withdraw | `0x45777d22955ebbbdfb0e9a3ca30c63ec8fb731c0f49a96a1bf36deb20b143299` | 1.125000 | 1.125000 | true |

- verdict: **UPHELD · tier severe**, confidence 95%
- payout: 0.040000
- clause applied: Removing or renaming a key, or reordering a method's parameters, is a major release and requires a deprecation notice in the README shipped at least one release earlier.
- change relied on: contracts/semver_bond.py: renamed key 'refunded_atto' to 'refund_credited_atto' (and added 'collect_with') in returned dicts of register_package, top_up_bond, and file_claim
- claimant owed after the verdict: 0.055000
- claimant balance now: 303.752000

Adjudication moved no value in or out of the contract. It only changed
which of the two internal owners the value belonged to, which is why the
held column is unchanged between filing and the verdict.

## Final state

- contract balance: 1.125000
- owed: 1.125000
- solvent: true
