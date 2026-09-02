/**
 * Seed SemverBond with three real packages and three real disputes.
 *
 * The point of this data set: all three diffs are genuine, historically
 * contested releases. What differs is the POLICY each maintainer wrote. The
 * verdicts should diverge because the policies diverge - not because the
 * code does.
 */
import {
  loadDeployment,
  deployerClient,
  clientFor,
  DEMO_CLAIMANT_KEY,
  send,
  read,
  pause,
} from "./lib.mjs";

// Bonds and stakes are real transfers now, so these are sized for a
// testnet balance rather than the round numbers a whitepaper would use.
const GEN = (n) => BigInt(Math.round(n * 1e6)) * 10n ** 12n;

// The three upstream packages below adjudicate real, historically disputed
// releases, but nobody deploying this contract controls psf/requests. They
// are seeded through register_demo_package, which stamps them PROV_DEMO and
// surfaces them as unverified everywhere.
//
// The entry after them is the opposite: this repo, registered through the
// real register_package path, which proves repository control by reading
// .semverbond from the default branch. It carries a "verified" badge that
// the other three cannot earn.
const PACKAGES = [
  {
    ecosystem: "pypi",
    name: "requests",
    repo: "psf/requests",
    demo: true,
    bond: GEN(0.5),
    policy: `Public API means every name exported from requests/__init__.py and documented at requests.readthedocs.io.

Explicitly public: Session, Request, Response, PreparedRequest, HTTPAdapter, and the documented signatures of HTTPAdapter.send, build_response, init_poolmanager, proxy_manager_for and cert_verify. Subclassing HTTPAdapter and overriding those documented methods is a supported extension point and their signatures are covered by this policy.

Explicitly NOT public: anything under requests.packages, any name prefixed with an underscore, the exact wording of exception messages, and the order of headers on the wire.

Dropping a Python version that has reached upstream end-of-life is a MINOR release, not a major one. Performance characteristics are never covered by this policy.

Removal requires a DeprecationWarning shipped in at least two prior minor releases.`,
  },
  {
    ecosystem: "crates",
    name: "serde",
    repo: "serde-rs/serde",
    demo: true,
    bond: GEN(0.3),
    policy: `Public API means the Rust items exported from the serde crate root and the attribute syntax accepted by serde_derive: Serialize, Deserialize, Serializer, Deserializer, and the documented container and field attributes.

Items marked #[doc(hidden)] and anything under serde::__private are internal and may change at any time.

Raising the minimum supported Rust version is treated as a minor release.

Build-time behaviour, dependency graph, and the distribution format of the crate are outside the scope of this policy. This policy governs the API surface only.`,
  },
  {
    ecosystem: "npm",
    name: "express",
    repo: "expressjs/express",
    demo: true,
    bond: GEN(0.25),
    policy: `Express is maintained on a best-effort basis by volunteers.

The public API is whatever the maintainers consider public at the time of a given release. Users are expected to read the release notes before upgrading.

We try our best not to break things, but we reserve the right to change any behaviour in any release if we believe it improves the framework or its security posture.`,
  },
  {
    // Registered through the real path. The contract fetches .semverbond
    // from this repo's default branch and requires it to name the
    // registrant's address, so this entry proves control rather than
    // asserting it.
    ecosystem: "github",
    name: "SemverBond",
    repo: "zorba999/SemverBond",
    demo: false,
    bond: GEN(0.1),
    policy: `Public API means the intelligent contract's @gl.public.write and @gl.public.view method names, their parameter order, and the key names of the dicts they return.

Explicitly public: register_package, file_claim, adjudicate, get_package, get_claim, list_packages, list_claims, get_stats, and every key documented in the README as part of a view payload.

Explicitly NOT public: any helper prefixed with an underscore, the exact wording of reasoning and policy_note strings, the prompt text sent to validators, and the relevance ranking weights used to order evidence.

Adding a key to a returned dict is a minor release. Removing or renaming a key, or reordering a method's parameters, is a major release and requires a deprecation notice in the README shipped at least one release earlier.`,
  },
];

const CLAIMS = [
  {
    package_id: "pypi:requests",
    base_ref: "v2.31.0",
    head_ref: "v2.32.0",
    stake: GEN(0.005),
    breakage: `We ship a custom HTTPAdapter subclass that overrides cert_verify(self, conn, url, verify, cert) to point at a corporate CA bundle. After upgrading from 2.31.0 to 2.32.0 every HTTPS request through that adapter fails, because the adapter is no longer the component that resolves verification the way it used to. This is a documented extension point and the release was published as a minor version with no deprecation cycle.`,
  },
  {
    package_id: "crates:serde",
    base_ref: "v1.0.170",
    head_ref: "v1.0.171",
    stake: GEN(0.005),
    breakage: `After 1.0.171 our build began pulling a precompiled binary artifact for the derive macro instead of building it from source. Our air-gapped CI cannot fetch or execute it, so the build fails outright. Shipping a precompiled blob changes how the crate is consumed and it landed in a patch release with no warning.`,
  },
  {
    package_id: "npm:express",
    base_ref: "4.18.2",
    head_ref: "4.19.0",
    stake: GEN(0.005),
    breakage: `Upgrading from 4.18.2 to 4.19.0 changed how res.redirect and the query parser handle percent-encoded values. Several of our route tests that assert on the exact Location header and on parsed query shapes now fail. We expected a minor bump to be a drop-in upgrade.`,
  },
];

const { address } = loadDeployment();
const { client: maintainer, account: maintainerAccount } = deployerClient();
const { client: claimant, account: claimantAccount } = clientFor(DEMO_CLAIMANT_KEY);

console.log(`
  SemverBond seed
  ─────────────────────────────────────────────
  contract    ${address}
  maintainer  ${maintainerAccount.address}
  claimant    ${claimantAccount.address}

  Registration runs an LLM policy grading through consensus,
  so each of these takes a while.
`);

const existing = await read(maintainer, address, "list_packages");
const known = new Set((existing ?? []).map((p) => p.package_id));

for (const pkg of PACKAGES) {
  const id = `${pkg.ecosystem}:${pkg.name}`;
  if (known.has(id)) {
    console.log(`  · ${id} already registered, skipping`);
    continue;
  }
  // Verified entries go through register_package, which proves control of
  // the repo and the package name before anything is stored. Showcase
  // entries go through the owner-only path and are stamped unverified.
  const method = pkg.demo ? "register_demo_package" : "register_package";
  await send(
    maintainer,
    address,
    method,
    [pkg.ecosystem, pkg.name, pkg.repo, pkg.policy],
    `register ${id}${pkg.demo ? " (showcase, unverified)" : " (proving control)"}`,
    pkg.bond, // the bond IS the value sent
  );
  await pause(2500);
}

console.log("");

const openClaims = await read(claimant, address, "list_claims", [""]);
const seen = new Set(
  (openClaims ?? []).map((c) => `${c.package_id}|${c.base_ref}|${c.head_ref}`),
);

for (const claim of CLAIMS) {
  const key = `${claim.package_id}|${claim.base_ref}|${claim.head_ref}`;
  if (seen.has(key)) {
    console.log(`  · claim on ${key} already exists, skipping`);
    continue;
  }
  await send(
    claimant,
    address,
    "file_claim",
    [claim.package_id, claim.base_ref, claim.head_ref, claim.breakage],
    `claim ${claim.package_id} ${claim.base_ref}→${claim.head_ref}`,
    claim.stake, // the stake IS the value sent
  );
  await pause(2500);
}

const packages = await read(maintainer, address, "list_packages");
const claims = await read(maintainer, address, "list_claims", [""]);

console.log(`
  ✓ seeded
  ─────────────────────────────────────────────`);
for (const p of packages ?? []) {
  console.log(
    `  ${p.package_id.padEnd(22)} ${(p.verified ? "verified" : "unverified").padEnd(10)} policy strength ${String(p.policy_strength).padStart(3)}/100   trust ${p.trust_score}`,
  );
}
console.log("");
for (const c of claims ?? []) {
  console.log(`  claim #${c.claim_id}  ${c.package_id}  ${c.status}`);
}
console.log(`
  Next:  npm run adjudicate -- <claimId>
`);
