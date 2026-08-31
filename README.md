# SemverBond

**On-chain accountability for semantic versioning promises, adjudicated by GenLayer validators.**

A maintainer puts a bond behind an **API policy** they write themselves in plain
language. Any consumer can claim that a release violated it. GenLayer validators
read the policy, fetch the real diff, and decide, with the bond and the
maintainer's public reliability score both moving on the outcome.

Live on **GenLayer StudioNet** · contract
[`0x4e5497B536Dd41c3Df7883595ce42d0f29E70077`](https://explorer-studio.genlayer.com/address/0x4e5497B536Dd41c3Df7883595ce42d0f29E70077)

> ### Demonstration accounting, not value
>
> Bonds, stakes, slashes and payouts in this project are **bookkeeping held
> inside the contract**. StudioNet is gasless and accounts hold no GEN, so
> nothing is escrowed, transferred or redeemable, and `withdraw` moves
> nothing. Every view returning a monetary figure also returns
> `accounting: "demonstration"` and `value_backed: false`.
>
> The numbers model what a value-backed deployment would do. They are not
> real economic accountability, and no claim of that is made anywhere in this
> repository or on the site. What is real is the adjudication that moves
> them.

---

## Why this needs GenLayer

A diffing tool can list what changed. It cannot answer *"does this change break
**this maintainer's own written rule**?"*. That is a reading of a sentence,
applied to code.

And whoever performs that reading must not be one of the two parties, or the
verdict is worth nothing. Today the only judge is the person who shipped the
release.

GenLayer is where a clause like

> *"anything under `internal/` is not public unless it appears in the docs"*

becomes **executable**: interpreted by validators who have no stake in the
outcome, with an appeal path if they get it wrong.

---

## What a claim is bound to

A verdict only means something if what it judged cannot move afterwards, so
every claim pins its own inputs the moment it is filed:

- **Commit SHAs, not tags.** Both refs are resolved through the GitHub API at
  filing time and the compare is fetched by SHA. A git tag is a movable
  pointer; a maintainer who could force-move `v1.5.0` could otherwise rewrite
  the evidence under a pending claim.
- **A policy snapshot.** The policy text and its version are copied into the
  claim. `adjudicate` reads the claim, never live package state, so editing a
  policy afterwards cannot reach a claim already filed.

Both are visible on every claim in the UI and in `get_claim`.

## Identity

`register_package` proves control of both halves of the identity before it
stores anything:

| Half | Proof |
|---|---|
| Repository | A `.semverbond` file in the default branch names the registrant's address. Only someone who can commit there can put it there. |
| Package name | The ecosystem registry's metadata for that name points back at the same repository. |

Chaining the two gives: *the registry says `npm:foo` lives at `owner/repo`,
and this address controls `owner/repo`, therefore this address controls
`npm:foo`*. `github:` packages are repository-native, so the repo proof is
the whole identity.

Both fetches run under `strict_eq`, so every validator reads the same file.

## The seeded showcase

Nobody deploying this contract controls `psf/requests`, so the three upstream
packages are seeded through an owner-only `register_demo_package` that stamps
them **unverified** and labels them that way everywhere they appear. Their
diffs are real; the claim of maintainer identity is the staged part.

`github:SemverBond` is this repository, registered through the real
`register_package` path. Its `control_proof` on chain reads:

```
.semverbond in zorba999/SemverBond@HEAD names 0x4e00eda6...02753b9f
```

| Package | Identity | Policy strength | Claim | Verdict |
|---|---|---|---|---|
| `pypi:requests` | unverified | **78** | `v2.31.0 → v2.32.0`, custom `HTTPAdapter` broke | REJECTED, 76% |
| `crates:serde` | unverified | **82** | `v1.0.170 → v1.0.171`, precompiled binary | REJECTED, 100% |
| `npm:express` | unverified | **8** | `4.18.2 → 4.19.0`, redirect handling changed | REJECTED, 97% |
| `github:SemverBond` | **control proven** | **86** | none filed | n/a |

All three currently reject, and the reasons are the interesting part.

**Express is the thesis.** Validators *did* find the behavioural change in
`lib/response.js` and still ruled no breach, because that policy reserves the
right to change any behaviour in any release. The maintainer is protected
from claims and their badge is worth **8/100**. You cannot write your way out
of the system; you can only choose which side of it to be worthless on.

**Requests is the guardrail.** The evidence does contain the hunk that
rewrites `cert_verify`, and the verdict still says no breach, because that
policy protects *documented signatures* and the signature did not change,
only the behaviour behind it. That is a defensible reading of the policy as
written, and it is a good illustration of why the policy is the thing that
decides.

An earlier revision of this README advertised this claim as upheld with a
100 GEN slash. That was one sampling of a non-deterministic judge and it did
not reproduce; the table above is what the deployed contract actually
returns. The slashing path is implemented and unit-reachable but is not
currently exercised by the seeded data.

## Architecture

```
contracts/semver_bond.py     the intelligent contract (Python / GenVM)
scripts/deploy.mjs           deploy to StudioNet
scripts/seed.mjs             register 4 packages, file 3 claims
scripts/adjudicate.mjs       push claims through consensus
src/wallet/                  the wallet adapter (burner + MetaMask)
src/lib/contract.js          typed binding over the contract ABI
src/lib/motion.js            GSAP reveal vocabulary
src/components/              the page
```

### The two-stage adjudication

Adjudication is deliberately split, because the two halves need *different*
consensus rules.

**Stage A, evidence (`gl.eq_principle.strict_eq`)**
Fetch the GitHub compare between two immutable refs and canonicalise it. Every
validator must produce byte-identical evidence or there is nothing to argue
about.

The subtle part is **what survives truncation**, and it bites at two levels.

*Which files.* A release compare is mostly noise, and naive alphabetical
truncation keeps `.github/` and `docs/` while discarding the source that
decides the case. Files are ranked by relevance (entry points, then source,
manifests, tests, noise) before truncation, and the evidence reports how many
source files were dropped so the judge cannot read silence as proof of
absence.

*Which hunks.* Clipping a file's patch at its first 900 characters assumes
the decisive change sits near the top, which is rarely true: in the requests
compare the whole dispute turns on a hunk far below that cut, so a head clip
hid the only thing worth reading and the judge answered "none found" to a
question it had never been shown. Patches are now split on hunk boundaries
and scored by how many of the identifiers the claimant *named* they mention,
densest first, then reassembled in file order.

Identifier extraction only accepts code-shaped tokens (an underscore, an
interior capital, a dot), because ordinary prose words like "because" or
"every" match nearly every hunk and drown the signal. The claimant gets to
point at an exhibit; they never get to decide, and they can only promote
material already in the diff. The breakage text is on-chain and identical
for every validator, so selection stays deterministic and strict equality
still holds.

**Stage B, judgment (`gl.vm.run_nondet_unsafe`)**
Each validator forms its **own** verdict and compares decision fields:

- breach versus no-breach admits **no** tolerance
- **the tier must match exactly.** It is not a label, it is the payout:
  `TIER_PAYOUT_BPS` turns it straight into a fraction of the bond, and major
  versus severe is a 30% difference. Tolerating one tier of drift would
  settle a payout no quorum ever agreed to.
- confidence may differ by 40
- a breach verdict must cite a concrete change, or it is rejected

Because the tier now has to carry consensus exactly, the severity ladder in
the prompt is first-match-wins rather than a vibe: independent judges have to
be able to land on the same rung.

No validator ever rubber-stamps the leader's answer.

### Anti-gaming: the policy is graded too

An empty policy would be a free pass, so registration itself runs a scored
consensus round on how *enforceable* the policy is. A self-exempting policy
lands in the 0 to 25 band and the trust badge it earns is worthless, which is
exactly what happened to the Express entry.

### Prompt injection

Changelogs, commit messages and claim text are written by strangers. All of it
is fenced and labelled untrusted in the prompt, and the contract treats it
strictly as evidence.

---

## Running it

```bash
npm install
```

Put a StudioNet key in `.env` (see `.env.example`). **StudioNet is gasless**, so
the key signs but needs no balance.

```bash
npm run deploy      # deploy, writes src/lib/deployment.json
```

```bash
npm run seed        # register 4 packages + file 3 claims
```

```bash
npm run adjudicate all
```

```bash
npm run dev
```

Lint the contract against the real GenVM SDK before deploying:

```bash
npm run lint:contract
```

---

## Deploying to Vercel

The repo **is** the Vercel project. Vite sits at the root, so no root-directory
setting is needed.

```bash
vercel
```

Framework preset `Vite`, build `npm run build`, output `dist`, all already set in
`vercel.json`.

`src/lib/deployment.json` is committed on purpose: it holds only the public
contract address and the frontend imports it at build time. To repoint a
deployment without touching the repo, set `VITE_CONTRACT_ADDRESS` in the Vercel
dashboard.

No secret is ever needed at build time. The site is read-only until a visitor
connects their own wallet.

---

## The wallet adapter

Two connectors behind one interface (`src/wallet/WalletProvider.jsx`). Nothing
downstream knows which one is live.

| Connector | What it is |
|---|---|
| **Burner** | A keypair generated in the browser, kept in `localStorage`. StudioNet is gasless, so it transacts immediately: no extension, no faucet, no seed phrase. |
| **MetaMask** | Real MetaMask via the GenLayer Snap (`client.connect("studionet")`). |

Reads use a separate wallet-free client, so the whole site is browsable before
anyone connects.

---

## Known limits

- **Bonds are demonstration accounting, not value.** StudioNet is gasless and
  accounts hold no GEN, so there is nothing to escrow. Bonds, stakes, slashes
  and payouts are atto-denominated bookkeeping that models what a
  value-backed deployment would do, `withdraw` transfers nothing, and every
  view returning a monetary figure also returns `accounting: "demonstration"`
  so no consumer can mistake these for funds. This is a deliberate labelling
  choice rather than a claim of economic accountability.
- **GitHub rate limits.** The contract calls the unauthenticated GitHub API, so
  every validator consumes quota. A 403 or 429 is classified `[TRANSIENT]`,
  which makes validators agree they were rate-limited rather than disagree on a
  verdict. Under sustained load, adjudication will stall rather than produce a
  wrong answer.
- **StudioNet is rate limited** to 60 req/min, 1000/hr and 10000/day per IP.
  The seed script paces itself accordingly.
- **Evidence is truncated** to 30 files and roughly 900 characters of patch
  each. The contract reports what it dropped and caps confidence when source
  files were omitted, but a break hidden in the 31st most relevant file can be
  missed.
