# Rejected-claim evidence, StudioNet

Produced by `npm run demonstrate:refunds`. Every row is a real
transaction; the hashes are checkable on the explorer.

- Network: StudioNet (chain 61999)
- Contract: `0xD4f27def5C5c6cbce67fa78132936c4DE6AcE08c`
- Claimant: `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`
- Recorded: 2026-09-12T14:07:23.644Z
- Result: **all conditions passed**

## Each rejection condition

A rejected claim must execute successfully, credit the full attached amount back, and leave the bond ledger untouched.

| Condition | Execution | Attached | Claimant before → after | Contract before → after | Owed before → after | Solvent |
|---|---|---|---|---|---|---|
| invalid package id | SUCCESS | 0.005000 | 303.724000 → 303.719000 | 1.185000 → 1.190000 | 1.185000 → 1.190000 | true |
| self-claim | SUCCESS | 0.005000 | 303.719000 → 303.719000 | 1.190000 → 1.195000 | 1.190000 → 1.195000 | true |
| identical refs | SUCCESS | 0.005000 | 303.719000 → 303.714000 | 1.195000 → 1.200000 | 1.195000 → 1.200000 | true |
| empty ref | SUCCESS | 0.005000 | 303.714000 → 303.709000 | 1.200000 → 1.205000 | 1.200000 → 1.205000 | true |
| insufficient stake | SUCCESS | 0.000000 | 303.709000 → 303.709000 | 1.205000 → 1.205000 | 1.205000 → 1.205000 | true |
| short breakage | SUCCESS | 0.005000 | 303.709000 → 303.704000 | 1.205000 → 1.210000 | 1.205000 → 1.210000 | true |
| duplicate claim | SUCCESS | 0.005000 | 303.704000 → 303.699000 | 1.210000 → 1.215000 | 1.210000 → 1.215000 | true |
| refs on one commit | SUCCESS | 0.005000 | 303.699000 → 303.694000 | 1.215000 → 1.220000 | 1.215000 → 1.220000 | true |

### Transaction hashes

- **invalid package id** — `0x4d98514ad97ffaeea11b4347bfa0e2983e2ea56826311676c8fbf46155a40828` (SUCCESS)
- **self-claim** — `0x8f5f806f7ab9946ace3265e5402eaef585d21500d8cef2d2f9fd4dae1b7a86e3` (SUCCESS)
- **identical refs** — `0x46349fe247a03e554023f7bb1ba7552c57bc01ae341ece3985b846afae809a6d` (SUCCESS)
- **empty ref** — `0x3dc0fbc24b3c24bc3b8dccc1fbd00a9e2c41b53eb984fc244f715eadfcafa2b9` (SUCCESS)
- **insufficient stake** — `0x78665cf9ccf3c84b4bbd2815f62077ba65a874ddb63edba4a6e2be241b51fd6e` (SUCCESS)
- **short breakage** — `0xa76f79edaff180dec5e4b1e9f83947c67496bb2403a84b2eb9ddf062662b0321` (SUCCESS)
- **duplicate claim** — `0x5bf483ba989357ac3885ae88e95ed17530db008641d862ce106d2ade327fdaee` (SUCCESS)
- **refs on one commit** — `0xc8916ae83a7dd356ffe1443f5d64f599a9a7eb0ffffc9be6dd3887f83ee6633f` (SUCCESS)

## Collecting the credited refunds

`withdraw` emits the payout as a separate transaction, so its own finalization proves nothing. What proves the refund is the recipient's balance.

- withdraw tx: `0xfae3eaca41ca708c2a162679c65124fe71c90814a485423ad08166773c6e89fb` (SUCCESS)
- payout tx: `0x3d56673599173d3e7ca00e0c4d7a778a8d45464d2b7fa5d1229632df9c738c15` — status 7 (FINALIZED), execution n/a, a plain transfer runs no code
- owed before: **0.035000 GEN**
- claimant balance: **303.694000 → 303.729000 GEN**
- actually received: **0.035000 GEN**
- still owed after: 0.000000 GEN
- contract holds: 1.185000 GEN
- solvent: true

## Final state

- contract balance: 1.185000 GEN
- owed: 1.185000 GEN
- solvent: true
