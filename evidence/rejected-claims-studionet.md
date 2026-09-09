# Rejected-claim evidence, StudioNet

Produced by `npm run demonstrate:refunds`. Every row is a real
transaction; the hashes are checkable on the explorer.

- Network: StudioNet (chain 61999)
- Contract: `0x0F1cc9D90d68869eaA4D021389520d371c3Fe4e7`
- Claimant: `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`
- Recorded: 2026-09-09T13:49:51.349Z
- Result: **all conditions passed**

## Each rejection condition

A rejected claim must execute successfully, credit the full attached amount back, and leave the bond ledger untouched.

| Condition | Execution | Attached | Claimant before → after | Contract before → after | Owed before → after | Solvent |
|---|---|---|---|---|---|---|
| invalid package id | SUCCESS | 0.005000 | 303.692000 → 303.687000 | 1.180000 → 1.185000 | 1.180000 → 1.185000 | true |
| self-claim | SUCCESS | 0.005000 | 303.687000 → 303.687000 | 1.185000 → 1.190000 | 1.185000 → 1.190000 | true |
| identical refs | SUCCESS | 0.005000 | 303.687000 → 303.682000 | 1.190000 → 1.195000 | 1.190000 → 1.195000 | true |
| empty ref | SUCCESS | 0.005000 | 303.682000 → 303.677000 | 1.195000 → 1.200000 | 1.195000 → 1.200000 | true |
| insufficient stake | SUCCESS | 0.000000 | 303.677000 → 303.677000 | 1.200000 → 1.200000 | 1.200000 → 1.200000 | true |
| short breakage | SUCCESS | 0.005000 | 303.677000 → 303.672000 | 1.200000 → 1.205000 | 1.200000 → 1.205000 | true |
| duplicate claim | SUCCESS | 0.005000 | 303.672000 → 303.667000 | 1.205000 → 1.210000 | 1.205000 → 1.210000 | true |
| refs on one commit | SUCCESS | 0.005000 | 303.667000 → 303.662000 | 1.210000 → 1.215000 | 1.210000 → 1.215000 | true |

### Transaction hashes

- **invalid package id** — `0xd2c08f0d69157917ef6223c9118978f226e3ae003c11a8c7a51042eb937bac6b` (SUCCESS)
- **self-claim** — `0x07a7b56a4a55934599070e19ea35ce78c91566e995bb9d675ce1b3b6763189c1` (SUCCESS)
- **identical refs** — `0x5df6140731b02497f4853da1a8b2815adf354ca389243cf56caa3c2f390502e6` (SUCCESS)
- **empty ref** — `0x93b6d94fc10e50054190f16beb310313790384146186d824fc2a3f93af473821` (SUCCESS)
- **insufficient stake** — `0x3fe883cca04b7027c0788de7ccd96df70f3b4be499681c960b0948da874c8b9f` (SUCCESS)
- **short breakage** — `0xa8d9972fbe795e5d1fd4a1a6e0c4c879dccce33987e560da68c8f6eac423964d` (SUCCESS)
- **duplicate claim** — `0x595cb96142fe5b7ec5ddb727bc9f9a04729d76d9ea2556dcb864b37b2504064b` (SUCCESS)
- **refs on one commit** — `0x69914dc8b92718b11ddd97c10ba05aa6a5205dc5fad82eb6031cd6502855c829` (SUCCESS)

## Collecting the credited refunds

`withdraw` emits the payout as a separate transaction, so its own finalization proves nothing. What proves the refund is the recipient's balance.

- withdraw tx: `0x7540f2643aaa91395b53cce4890a611b56e10c8a8a477bef2919afc4ed94e1dc` (SUCCESS)
- payout tx: `0x591628d4f824276fd43b479273aae2b56b863981c4ce80637597c6cd472d3aff` — status 7, execution ?
- owed before: **0.030000 GEN**
- claimant balance: **303.662000 → 303.692000 GEN**
- actually received: **0.030000 GEN**
- still owed after: 0.000000 GEN
- contract holds: 1.185000 GEN
- solvent: true

## Final state

- contract balance: 1.185000 GEN
- owed: 1.185000 GEN
- solvent: true
