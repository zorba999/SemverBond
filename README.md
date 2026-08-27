# SemverBond

**On-chain accountability for semantic versioning promises, adjudicated by GenLayer validators.**

A maintainer stakes a bond behind an **API policy** they write themselves in plain
language. Any consumer can claim that a release violated it. GenLayer validators
read the policy, fetch the real diff, and decide, with money and reputation on
the line either way.

Live on **GenLayer StudioNet** · contract
[`0x804426Ce2d524584Be5128E625EA96059344559D`](https://studio.genlayer.com)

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

## The result, from the seeded demo

Three real packages, three real historically disputed releases. The diffs are all
genuine. **What differs is the policy each maintainer wrote**, and that is what
moves the verdict.

| Package | Policy strength | Claim | Verdict |
|---|---|---|---|
| `pypi:requests` | **82**, precise | `v2.31.0 → v2.32.0`, custom `HTTPAdapter` broke | **UPHELD · major**, 100 GEN slashed |
| `crates:serde` | **82**, precise | `v1.0.170 → v1.0.171`, precompiled binary | **REJECTED**, policy governs API surface only |
| `npm:express` | **8**, self-exempting | `4.18.2 → 4.19.0`, redirect handling changed | **REJECTED**, policy permits it |

The Express case is the whole thesis. Validators **did** find the behavioural
change in `lib/response.js`, and still ruled no breach, because that policy
reserves the right to change anything. The maintainer is protected from claims
and their badge is worth **8/100**. You cannot write your way out of the system.
You can only choose which side of it to be worthless on.

The `requests` verdict cites the exact file, `src/requests/adapters.py`, and the
exact clause it applied.

---

## Architecture

```
contracts/semver_bond.py     the intelligent contract (Python / GenVM)
scripts/deploy.mjs           deploy to StudioNet
scripts/seed.mjs             register 3 packages, file 3 claims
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

The subtle part is **which** files survive truncation. A release compare is
mostly noise, and naive alphabetical truncation keeps `.github/` and `docs/`
while discarding the source that decides the case. Files are ranked by relevance
(entry points, then source, manifests, tests, noise) *before* truncation, and the
evidence reports how many source files were dropped so the judge cannot read
silence as proof of absence.

**Stage B, judgment (`gl.vm.run_nondet_unsafe`)**
Each validator forms its **own** verdict and compares decision fields:

- breach versus no-breach admits **no** tolerance, because it is the field that
  moves money
- severity may drift **one** tier, never two
- confidence may differ by 40
- a breach verdict must cite a concrete change, or it is rejected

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
npm run seed        # register 3 packages + file 3 claims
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

- **Bonds are an internal ledger.** StudioNet is gasless and accounts hold no
  GEN, so bonds and payouts are accounted in atto-units inside the contract
  rather than moved as native value. The economics are real, the tokens are
  testnet.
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
