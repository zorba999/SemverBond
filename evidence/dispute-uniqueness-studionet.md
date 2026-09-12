# One dispute, two wallets

The duplicate fingerprint is the package and the pinned commits only.
The claimant is deliberately not part of it, so the same dispute cannot
be filed again from a second address and adjudicated twice on identical
evidence.

- Network: StudioNet (chain 61999)
- Contract: `0xD4f27def5C5c6cbce67fa78132936c4DE6AcE08c`
- Dispute: `pypi:requests` `v2.30.0` to `v2.31.0`
- Recorded: 2026-09-12T14:00:23.353Z

| Wallet | Transaction | Execution | Claims before → after | Credits before → after | Outcome |
|---|---|---|---|---|---|
| A `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `0x391654400805b3cd03334ad319181140367dcdd2bc3aef8b67f234f24e4d3ca8` | SUCCESS | 3 → 4 | 0.005000 → 0.005000 | **filed** |
| B `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `0x1671e3f83bd8b3f0b4432fed847ae8d75662fc0a1352cca72339d9584dcb0439` | SUCCESS | 4 → 4 | 0.005000 → 0.010000 | **refused, stake credited** |

Wallet B's transaction executed SUCCESS, because a refusal is data
rather than a revert. No second claim was written and the full stake was
credited back, collectable with withdraw.

Solvent afterwards: true. Surplus: 0.000000 GEN.
