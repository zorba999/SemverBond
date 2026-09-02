/**
 * Run adjudication on one claim, or on every OPEN claim.
 *
 *   node scripts/adjudicate.mjs 1     # one claim
 *   node scripts/adjudicate.mjs all   # every open claim, spaced out
 *
 * This is the slow path: a deterministic GitHub fetch under strict_eq, then
 * an LLM judgment where every validator forms its own verdict. Expect a
 * minute or more per claim.
 */
import { loadDeployment, deployerClient, send, read, pause } from "./lib.mjs";

/** atto -> GEN, keeping the decimals that sub-1 bonds live in. */
const gen = (atto) => (Number(BigInt(atto)) / 1e18).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");

const target = (process.argv[2] ?? "all").trim();

const { address } = loadDeployment();
const { client } = deployerClient();

const claims = (await read(client, address, "list_claims", [""])) ?? [];
const open = claims.filter((c) => c.status === "OPEN");

let queue;
if (target === "all") {
  queue = open.map((c) => c.claim_id);
} else {
  const id = Number(target);
  if (!Number.isInteger(id)) {
    console.error(`\n  ✗ Not a claim id: ${target}\n`);
    process.exit(1);
  }
  queue = [id];
}

if (queue.length === 0) {
  console.log("\n  Nothing open to adjudicate.\n");
  process.exit(0);
}

console.log(`
  SemverBond adjudication
  ─────────────────────────────────────────────
  contract  ${address}
  queue     ${queue.join(", ")}
`);

for (const claimId of queue) {
  await send(client, address, "adjudicate", [claimId], `adjudicate #${claimId}`);

  const claim = await read(client, address, "get_claim", [claimId]);
  const bar = "─".repeat(45);
  console.log(`
  ${bar}
  claim #${claim.claim_id}  ${claim.package_id}  ${claim.base_ref} → ${claim.head_ref}
  verdict    ${claim.status}   tier: ${claim.tier}   confidence: ${claim.confidence}%
  evidence   ${claim.files_seen} files / ${claim.commits_seen} commits
  clause     ${claim.clause}
  change     ${claim.change}
  payout     ${gen(claim.payout_atto)} GEN
  reasoning  ${String(claim.reasoning ?? "").replace(/\n/g, " ")}
  ${bar}
`);

  if (queue.length > 1) await pause(4000);
}

const packages = (await read(client, address, "list_packages")) ?? [];
console.log("  Scoreboard");
console.log("  ─────────────────────────────────────────────");
for (const p of packages) {
  console.log(
    `  ${p.package_id.padEnd(18)} trust ${String(p.trust_score).padStart(3)}  ` +
      `upheld ${p.claims_upheld}/${p.claims_total}  ` +
      `bond ${gen(p.bond_atto)} GEN`,
  );
}
console.log("");
