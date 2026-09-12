# SemverBond

**On-chain accountability for semantic versioning promises, adjudicated by GenLayer validators.**

A maintainer puts a bond behind an **API policy** they write themselves in plain
language. Any consumer can claim that a release violated it. GenLayer validators
read the policy, fetch the real diff, and decide, with the bond and the
maintainer's public reliability score both moving on the outcome.

Live on **GenLayer StudioNet** · contract
[`0xD4f27def5C5c6cbce67fa78132936c4DE6AcE08c`](https://explorer-studio.genlayer.com/address/0xD4f27def5C5c6cbce67fa78132936c4DE6AcE08c)

**Recorded runs are committed in [`evidence/`](evidence/)**: every rejection
condition and the full claim-to-withdrawal path, with finalized transaction
hashes, execution results, and balances either side of each step.

> ### Value-backed settlement
>
> Bonds and stakes are **native GEN sent with the call**. `register_package`
> and `file_claim` are payable and the contract custodies the value.
> `withdraw` is the only way it leaves again, and it goes out over the EVM
> interface, for the reason set out below.
>
> Settlement only ever moves that value between two owners, the package bond
> and a claimant's withdrawable balance, so the contract cannot mint:
>
> ```
> sum(bonds) + sum(withdrawable) == custodied
> ```
>
> `get_solvency` returns both sides, and `npm run verify:solvency` checks
> them against the RPC balance. These are StudioNet testnet tokens, which is
> why the amounts are fractions of a GEN rather than round numbers.

## Payable methods never raise

A reverted GenVM transaction does **not** return the value attached to it.
The rollback undoes storage; the native value stays with the contract. So a
`raise` inside a payable method silently confiscates the caller's money and
leaves the contract holding value it owes to nobody.

This was measured, not assumed. Filing a claim against a package that does
not exist rolled back with `[EXPECTED] unknown package` and still moved
0.005 GEN from the caller to the contract, with `owed` unchanged:

```
result  {"status":"rollback","payload":"[EXPECTED] unknown package"}
contract balance  +0.005 GEN     owed  +0
claimant balance  -0.005 GEN
```

So every payable entry point validates into a **reason string** instead of
raising. On failure it writes no claim and no bond, credits the full amount
back, and returns `accepted: false` with the reason. The transaction
succeeds; the rejection is data.

Non-payable methods still raise, because there is nothing to strand. A
static check in the test suite asserts no `raise` is reachable from any
payable entry point.

### Only one transfer path reaches a wallet

There are two ways to send value out, and the obvious one does not work.

`gl.get_contract_at(addr).emit_transfer()` resolves the recipient as a GenVM
contract. Paying a plain wallet that way fails the **triggered** message
with `Contract <addr> not found`, *after* the calling transaction has
already reported SUCCESS. The money never arrives and nothing surfaces the
failure. Both paths were measured on StudioNet with the same 0.003 GEN:

| Path | Triggered tx | Caller refunded |
|---|---|---|
| `get_contract_at().emit_transfer` | `status=5 ERROR "Contract … not found"` | **no, 0.003 GEN lost** |
| `gl.evm.contract_interface` | `status=7 FINALIZED` | **yes, net 0** |

The EVM interface sends with empty calldata, which is a plain native
transfer. It is now the only way value leaves this contract, and `withdraw`
is the only place that does it.

### A rejection credits, it does not send

Even with a working transfer, sending on the rejection path would put an
outbound message on the failure path, where a second failure would again be
invisible. So a refused call **credits** instead. The refund is owed from
the moment it is recorded, which keeps `custodied == owed` true, and the
caller collects it through `withdraw`. A payout that does bounce returns to
`__on_errored_message__` and is recorded as `returned_failed_atto` rather
than silently inflating the surplus.

This is why the contract returns `refund_credited_atto` and not
`refunded_atto`: nothing should be called a refund until the recipient's
balance has moved.

```bash
npm run demonstrate:refunds
```

drives all eight rejection conditions on StudioNet and records, for each, the
finalized hash, the execution result, and the claimant and contract balances
either side, then collects the accumulated credits and checks the wallet
actually received them.

The output is committed:
[`evidence/rejected-claims-studionet.md`](evidence/rejected-claims-studionet.md).
Every row executes `SUCCESS`, the contract's balance and `owed` both rise by
exactly the attached amount, the bond ledger does not move, and the wallet
ends up 0.030 GEN better off, which is the only thing that proves a refund
happened.

### One dispute, one claim, across every wallet

The duplicate fingerprint is the package and the pinned commits only. The
claimant is deliberately **not** part of it: keyed per wallet, the identical
dispute could be filed again from a second address and adjudicated twice on
the very same evidence. Driven from two wallets on StudioNet in
[`evidence/dispute-uniqueness-studionet.md`](evidence/dispute-uniqueness-studionet.md).

### A compare GitHub already cut short

The compare endpoint caps `files` at 300 a page and `commits` at 250, and
says so nowhere in the body, so a truncated response is shaped exactly like
a complete one. Reading one as complete would let a judge conclude "no such
change here" from a list the API had already trimmed.

The contract now pages through the file list, and records whether the API
still had more to give. `compare_complete` travels with the evidence into
the prompt, where a `none` verdict on an incomplete compare must cap its
confidence at 40 and say so, and it is stored on the claim as
`evidence_complete` so a settled verdict stays auditable.

### When a payout does not arrive

`withdraw` clears the credit and emits the transfer as a separate message,
and the runtime offers no callback for either outcome. Measured on
StudioNet: a bounced transfer neither fires `__on_errored_message__` nor
returns the value, so a failure cannot be detected from inside the contract.

`restore_failed_payout` is therefore an explicit repair rather than
something automatic, and the invariant is what makes it safe. It is capped
by the **surplus**, what the contract holds beyond everything it already
owes. If the payout really failed that value is still here and the restore
is backed; if it succeeded there is no surplus and the call is refused. It
can never mint and never make the contract insolvent.

### Finalized is not accepted

Because a refused filing now finalizes *successfully*, the UI cannot treat
finalization as success. Filing therefore goes through three phases:

1. **preflight** (`preflight_claim`, a free view) rejects the common
   mistakes before any value moves, so the user is not charged to be told
   the package name was wrong.
2. **submit**, guarded by a ref rather than the busy flag, because two fast
   clicks can both read `busy === false` before React re-renders.
3. **confirm**, which reads the claim list back. Two refusals cannot be
   caught by preflight, since both need the network: refs resolving to the
   same commit, and duplicates. Those finalize successfully having filed
   nothing, and the UI says so instead of showing a green tick.

The UI distinguishes three outcomes that are easy to conflate:

| Outcome | What it says |
|---|---|
| Finalized, execution failed | "execution failed (ERROR). Nothing was recorded." |
| Finalized, executed, refused | "Not filed… credited back, **not** sent", with a Collect button |
| Finalized, executed, accepted | "Finalized, executed and accepted" |

Collecting polls the recipient's balance and only reports "Refunded" once it
has actually moved, because `withdraw` emits the payout as a separate
transaction and its own finalization proves nothing.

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

| Package | Identity | Bond | Policy strength | Claims | Verdicts |
|---|---|---|---|---|---|
| `pypi:requests` | unverified | 0.510 GEN | **85** | 2 | REJECTED, 90% and 96% |
| `crates:serde` | unverified | 0.305 GEN | **88** | 1 | REJECTED, 92% |
| `npm:express` | unverified | 0.255 GEN | **15** | 1 | REJECTED, 96% |
| `github:SemverBond` | **control proven** | 0.100 GEN | **85** | 0 | n/a |

The contract holds 1.185 GEN and owes exactly that. Each rejected claim
folded its forfeited 0.005 stake into the bond it failed to take from, which
is why requests sits above its original 0.5.

**Express is the thesis.** Validators *did* find the behavioural change in
`lib/response.js` and still ruled no breach, because that policy reserves the
right to change any behaviour in any release. The maintainer is protected
from claims and their badge is worth **15/100**. You cannot write your way
out of the system; you can only choose which side of it to be worthless on.

**Requests is the guardrail.** The evidence contains the hunk that rewrites
`cert_verify`, and the verdict is still no breach, because that policy
protects *documented signatures* and the signature did not change, only the
behaviour behind it. That is a defensible reading of the policy as written.

**The contract has ruled against its own author.** On an earlier deployment
`github:SemverBond` lost two claims to an account that was not its
maintainer, on breaches of the policy this project published itself: a
dropped parameter on `register_package`, and a returned key renamed from
`refunded_atto` to `refund_credited_atto`, neither with the deprecation
notice that policy requires. Recorded with hashes in
[`evidence/claim-to-withdrawal-studionet.md`](evidence/claim-to-withdrawal-studionet.md).

An earlier revision of this README advertised the requests claim as upheld
with a slash. That was one sampling of a non-deterministic judge and did not
reproduce, so the table above is what the deployed contract actually
returns.

## Architecture

```
contracts/semver_bond.py     the intelligent contract (Python / GenVM)
tests/direct/                35 tests, no server, ~1s
scripts/deploy.mjs           deploy to StudioNet
scripts/verify-solvency.mjs  check custody against obligations on chain
scripts/demonstrate.mjs      the two live end-to-end proofs
scripts/demonstrate-refunds.mjs  every rejection condition, with balances
evidence/                    committed output of both demonstrations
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

Prove both paths end to end against the deployed contract:

```bash
npm run demonstrate
```

```bash
npm run dev
```

Lint the contract against the real GenVM SDK before deploying:

```bash
npm run lint:contract
```

---

## Tests

```bash
npm test
```

35 direct-mode tests run the real GenVM in-process with web and LLM calls
mocked. No server, no Docker, about a second.

| File | Covers |
|---|---|
| `test_settlement.py` | conservation: value changes owner, never appears. Bond floors, stake custody, upheld and rejected settlement, withdraw discharging exactly once, payout never exceeding the bond. |
| `test_binding.py` | the guarantees a verdict rests on: SHA and policy pinning, a rewritten policy failing to reach a filed claim, both halves of the identity proof, and the claim rules. |
| `test_evidence.py` | the pure selection helpers: identifier extraction, relevance ranking, and hunk selection recovering a change a head clip would lose. |
| `test_atomic_filing.py` | every rejection path, each asserting the call was refused, the full amount was refunded, and the books did not move: unknown package, self-claim, bad refs, same-commit refs, dust stake, short breakage, duplicates, ref-lookup failure, duplicate and unauthorised registration, stranger top-up, failed adjudication, and the full claim-to-withdrawal path. |

Two things worth knowing about what these can and cannot show.

The direct VM does not credit a contract's native balance when a payable
call carries value, so `custodied_atto` reads 0 in-process. The settlement
tests therefore assert the **owed** side, that `locked + credited` is
conserved and every atto has exactly one owner. Real custody is checked
against the deployed contract by `npm run verify:solvency`, which compares
the contract's own accounting to the RPC balance.

`gltest` 0.29.2 cannot load a contract on Windows: it dup's a temp file onto
stdin and then unlinks it, which POSIX allows and Windows does not.
`tests/direct/conftest.py` makes that one unlink non-fatal, narrowed to
`PermissionError` on paths inside the temp directory.

### What the tests found

Writing them surfaced a real bug. The rule that a breach must cite a
concrete change lived only in the validator comparison, which governs
agreement *between* nodes. A leader whose verdict nobody contradicted could
still settle an uncited breach and move value. The rule now also runs
deterministically in `adjudicate`, and both paths share one `_has_citation`
helper so they cannot drift.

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

- **Testnet value.** Settlement is value-backed and the contract really does
  custody what it is owed, but the tokens are StudioNet GEN from a faucet.
  The amounts are sized to that, so bonds are fractions of a GEN.
- **Withdrawal settles asynchronously.** `withdraw` zeroes the balance and
  then emits the transfer on `finalized`, so the credit is discharged in the
  same transaction while the transfer lands after it.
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
