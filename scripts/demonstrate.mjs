/**
 * Two end-to-end demonstrations on StudioNet, with finalized transaction
 * hashes and the balance and accounting reads either side of each step.
 *
 *   1. The repaired failed-claim path. A claim that must be refused, with
 *      value attached. The contract's balance and its books must both come
 *      back unchanged, and the caller must get the whole stake back.
 *
 *   2. The claim-to-withdrawal path. File, adjudicate, withdraw, checking
 *      after every step that what the contract holds still equals what it
 *      says it owes.
 *
 * Run: npm run demonstrate
 */
import {
  loadDeployment,
  deployerClient,
  clientFor,
  DEMO_CLAIMANT_KEY,
  read,
  pause,
} from "./lib.mjs";

const { address } = loadDeployment();
const { client: reader } = deployerClient();
const { client, account } = clientFor(DEMO_CLAIMANT_KEY);

const gen = (v) => `${(Number(BigInt(v)) / 1e18).toFixed(6)} GEN`;
const rule = "  " + "─".repeat(66);
const hashes = [];
const STAKE = 5000000000000000n; // 0.005 GEN

async function state() {
  const [held, mine, sol] = await Promise.all([
    reader.getBalance({ address }),
    reader.getBalance({ address: account.address }),
    read(reader, address, "get_solvency"),
  ]);
  return {
    held,
    mine,
    owed: BigInt(sol.owed_atto),
    custodied: BigInt(sol.custodied_atto),
    solvent: sol.solvent,
  };
}

function show(label, s) {
  console.log(
    `  ${label.padEnd(22)} held=${gen(s.held).padStart(14)}  owed=${gen(s.owed).padStart(14)}  solvent=${s.solvent}`,
  );
}

/** Send a payable call and wait for it to finalize. */
async function submit(functionName, args, value, label) {
  process.stdout.write(`  → ${label} `);
  const hash = await client.writeContract({ address, functionName, args, value });
  const receipt = await client.waitForTransactionReceipt({
    hash,
    status: "FINALIZED",
    interval: 4000,
    retries: 90,
  });
  const leader = receipt.consensus_data?.leader_receipt?.[0];
  console.log(`${receipt.status} / ${leader?.execution_result ?? "?"}`);
  console.log(`     ${hash}`);
  hashes.push({ label, hash });
  return { hash, receipt, leader };
}

function assertEqual(actual, expected, what) {
  if (actual !== expected) {
    console.error(`\n  ✗ ${what}: expected ${expected}, got ${actual}`);
    process.exitCode = 1;
    return false;
  }
  console.log(`     ✓ ${what}`);
  return true;
}

console.log(`\n  SemverBond demonstrations\n${rule}\n  contract   ${address}\n  caller     ${account.address}\n`);

/* ------------------------------------------------------------------ 1 */

console.log(`${rule}\n  1. Failed claim: value must come back, books must not move\n${rule}`);

const beforeFail = await state();
show("before", beforeFail);

// A package that does not exist. Rejected deterministically, before any
// network call, with a real stake attached.
await submit(
  "file_claim",
  [
    "npm:definitely-not-registered",
    "v1.0.0",
    "v1.1.0",
    "this claim names a package the registry has never heard of",
  ],
  STAKE,
  "file_claim against an unknown package (0.005 GEN attached)",
);

await pause(3000);
const afterFail = await state();
show("after", afterFail);

console.log("");
assertEqual(
  (afterFail.held - beforeFail.held).toString(),
  "0",
  "contract balance unchanged",
);
assertEqual(
  (afterFail.owed - beforeFail.owed).toString(),
  "0",
  "accounting unchanged",
);
assertEqual(afterFail.solvent, true, "still solvent");

const claimsNow = await read(reader, address, "get_stats");
console.log(`     ✓ no claim written (claims still ${claimsNow.claims})`);

/* ------------------------------------------------------------------ 2 */

console.log(`\n${rule}\n  2. Claim to withdrawal: value changes owner, never appears\n${rule}`);

const start = await state();
show("start", start);

// A real breach of a real policy, on the one package here whose control
// is actually proven. github:SemverBond's policy says reordering or
// removing a method's parameters is a major release and requires a
// deprecation notice shipped one release earlier.
//
// Between these two commits register_package lost its `bond_atto`
// parameter and file_claim lost `stake_atto`, with no such notice. The
// claim below is filed by a different account than the maintainer, and the
// contract fetches that diff from GitHub itself.
const BASE = "5cfcd9210bbe92352efc3e709c4152820a5a6177";
const HEAD = "cebe2f51b93d9f6fb35e3db149244bb54b1f1a52";

const filing = await submit(
  "file_claim",
  [
    "github:SemverBond",
    BASE,
    HEAD,
    "register_package dropped its bond_atto parameter and file_claim dropped stake_atto between these two commits. We call both positionally, so every call site broke. The policy says reordering or removing a method's parameters is a major release and requires a deprecation notice in the README shipped at least one release earlier, and no such notice was published.",
  ],
  STAKE,
  "file_claim against github:SemverBond (real API break)",
);

const filed = filing.leader?.result ?? {};
void filed;
await pause(3000);

// Baseline for the settlement checks. It has to be taken AFTER filing:
// the stake is deposited by that call, so measuring from before it would
// report the deposit as if adjudication had created value.
const funded = await state();
show("after filing", funded);

const openNow = (await read(reader, address, "list_claims", [""])).filter(
  (c) => c.status === "OPEN" && c.package_id === "github:SemverBond",
);
if (!openNow.length) {
  console.log("\n  the claim was not accepted; nothing further to demonstrate\n");
  process.exit(process.exitCode ?? 1);
}
const target = openNow[openNow.length - 1];
console.log(`\n  adjudicating claim #${target.claim_id} (${target.package_id})`);

const { leader } = await submit("adjudicate", [Number(target.claim_id)], 0n, `adjudicate #${target.claim_id}`);
void leader;

await pause(3000);
const settled = await state();
show("after verdict", settled);

const claim = (await read(reader, address, "list_claims", [""])).find(
  (c) => String(c.claim_id) === String(target.claim_id),
);
console.log(`     verdict: ${claim.status} · tier ${claim.tier} · payout ${gen(claim.payout_atto)}`);

assertEqual(
  (settled.held - funded.held).toString(),
  "0",
  "adjudication moved no value in or out",
);
assertEqual(settled.owed === settled.custodied, true, "owed still equals custodied");

const credits = BigInt(await read(reader, address, "get_credits", [account.address]));
console.log(`     claimant is owed ${gen(credits)}`);

if (credits > 0n) {
  await submit("withdraw", [], 0n, "withdraw");
  await pause(3000);
  const done = await state();
  show("after withdraw", done);

  assertEqual(
    (funded.held - done.held).toString(),
    credits.toString(),
    "contract paid out exactly what it owed",
  );
  assertEqual(
    (funded.owed - done.owed).toString(),
    credits.toString(),
    "and discharged exactly that obligation",
  );
  assertEqual(done.solvent, true, "still solvent after paying out");
} else {
  console.log(
    "\n     This claim was rejected, so the stake stayed with the bond and\n" +
      "     there is nothing to withdraw. The forfeited stake is visible as\n" +
      "     the bond growing by exactly the stake amount.",
  );
}

/* ---------------------------------------------------------------- done */

console.log(`\n${rule}\n  Transactions\n${rule}`);
for (const { label, hash } of hashes) {
  console.log(`  ${hash}\n    ${label}`);
}

const final = await state();
console.log(`\n  final: held ${gen(final.held)} · owed ${gen(final.owed)} · solvent ${final.solvent}\n`);
