/**
 * StudioNet demonstration of every rejected-claim condition.
 *
 * For each one this records: the finalized transaction hash, the execution
 * result, the claimant's balance before and after, the contract's balance
 * before and after, and the accounting reads either side. Then it collects
 * the accumulated refunds and proves the claimant's balance actually moved.
 *
 * The point is that no rejected claim can strand or retain the attached GEN.
 * A finalized transaction is never taken as proof that the refund arrived:
 * the only proof accepted here is the recipient's balance.
 *
 * Run: npm run demonstrate:refunds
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

const STAKE = 5000000000000000n; // 0.005 GEN
const DUST = 1n;
const gen = (v) => `${(Number(BigInt(v)) / 1e18).toFixed(6)}`;
const rule = "  " + "─".repeat(74);

const BREAKAGE =
  "our build broke after this upgrade and we can no longer call the documented entry point";

/** Every way a claim can be refused, and how to provoke it. */
const CONDITIONS = [
  {
    name: "invalid package id",
    args: ["npm:definitely-not-registered", "v1.0.0", "v1.1.0", BREAKAGE],
    value: STAKE,
    expect: "unknown package",
  },
  {
    name: "self-claim",
    args: ["github:SemverBond", "v1.0.0", "v1.1.0", BREAKAGE],
    value: STAKE,
    expect: "cannot claim on self",
    asMaintainer: true,
  },
  {
    name: "identical refs",
    args: ["pypi:requests", "v2.31.0", "v2.31.0", BREAKAGE],
    value: STAKE,
    expect: "refs must differ",
  },
  {
    name: "empty ref",
    args: ["pypi:requests", "", "v2.32.0", BREAKAGE],
    value: STAKE,
    expect: "both refs are required",
  },
  {
    name: "insufficient stake",
    args: ["pypi:requests", "v2.31.0", "v2.32.0", BREAKAGE],
    value: DUST,
    expect: "stake below minimum",
  },
  {
    name: "short breakage",
    args: ["pypi:requests", "v2.31.0", "v2.32.0", "broke"],
    value: STAKE,
    expect: "describe what actually broke",
  },
  {
    name: "duplicate claim",
    args: ["pypi:requests", "v2.31.0", "v2.32.0", BREAKAGE],
    value: STAKE,
    expect: "duplicate",
  },
  {
    name: "refs on one commit",
    args: [
      "pypi:requests",
      "v2.32.0",
      "d6ebc4a2f1f68b7e355fb7e4dd5ffc0845547f9f",
      BREAKAGE,
    ],
    value: STAKE,
    expect: "same commit",
  },
];

async function snapshot() {
  const [contract, claimant, sol, mine] = await Promise.all([
    reader.getBalance({ address }),
    reader.getBalance({ address: account.address }),
    read(reader, address, "get_solvency"),
    read(reader, address, "get_credits", [account.address]),
  ]);
  return {
    contract,
    claimant,
    owed: BigInt(sol.owed_atto),
    locked: BigInt(sol.locked_in_bonds_atto),
    // Global credits cover every account. The self-claim row is signed by
    // the maintainer, so its refund is owed to them, not to the claimant.
    // Checking the claimant's own row is what actually proves the refund.
    credited: BigInt(sol.owed_to_claimants_atto),
    mine: BigInt(mine),
    solvent: sol.solvent,
  };
}

console.log(`\n  Rejected-claim conditions on StudioNet\n${rule}`);
console.log(`  contract  ${address}`);
console.log(`  claimant  ${account.address}\n`);
console.log(
  `  ${"condition".padEnd(22)}${"exec".padEnd(9)}${"claimant Δ".padEnd(13)}${"contract Δ".padEnd(13)}credited Δ`,
);
console.log(rule);

const rows = [];
let failures = 0;
let expectedCredits = 0n;

for (const c of CONDITIONS) {
  const before = await snapshot();

  let hash = null;
  let exec = "?";
  let reason = "";
  try {
    const signer = c.asMaintainer ? reader : client;
    hash = await signer.writeContract({
      address,
      functionName: "file_claim",
      args: c.args,
      value: c.value,
    });
    const receipt = await signer.waitForTransactionReceipt({
      hash,
      status: "FINALIZED",
      interval: 4000,
      retries: 90,
    });
    exec = receipt.consensus_data?.leader_receipt?.[0]?.execution_result ?? "?";
  } catch (e) {
    exec = "THREW";
    reason = String(e).slice(0, 60);
  }

  await pause(2500);
  const after = await snapshot();

  const dClaimant = after.claimant - before.claimant;
  const dContract = after.contract - before.contract;
  const dCredited = after.credited - before.credited;
  const dMine = after.mine - before.mine;

  // A rejected claim by the maintainer is signed by the deployer, so the
  // claimant's balance is not the one that moves for that row.
  const payer = c.asMaintainer ? 0n : c.value;
  const creditOk = dCredited === c.value && dMine === payer;
  // The contract keeps the value either way; what changes is who it owes.
  const contractOk = dContract === c.value;
  const solventOk = after.solvent === true;
  const ok = creditOk && contractOk && solventOk && exec === "SUCCESS";

  if (!c.asMaintainer) expectedCredits += c.value;
  if (!ok) failures += 1;

  console.log(
    `  ${(ok ? "✓ " : "✗ ") + c.name.padEnd(20)}${exec.padEnd(9)}${gen(dClaimant).padEnd(13)}${gen(dContract).padEnd(13)}${gen(dCredited)}`,
  );
  rows.push({ ...c, hash, exec, dClaimant, dContract, dCredited, ok, reason });
}

/* ------------------------------------------------- collect what is owed */

console.log(`\n${rule}\n  Collecting the credited refunds\n${rule}`);

const beforeWithdraw = await snapshot();
console.log(
  `  owed to this claimant   : ${gen(beforeWithdraw.mine)} GEN (expected ${gen(expectedCredits)})`,
);
console.log(
  `  owed to everyone        : ${gen(beforeWithdraw.credited)} GEN (the self-claim refund is owed to the maintainer)`,
);

let withdrawHash = null;
if (beforeWithdraw.mine > 0n) {
  withdrawHash = await client.writeContract({
    address,
    functionName: "withdraw",
    args: [],
    value: 0n,
  });
  const r = await client.waitForTransactionReceipt({
    hash: withdrawHash,
    status: "FINALIZED",
    interval: 4000,
    retries: 90,
  });
  console.log(
    `  withdraw ${withdrawHash}\n  execution=${r.consensus_data?.leader_receipt?.[0]?.execution_result}`,
  );

  // The transfer is emitted as its own transaction, so finalization of the
  // withdraw call proves nothing on its own. Wait for the balance.
  let triggered = [];
  try {
    triggered = await client.getTriggeredTransactionIds({ hash: withdrawHash });
  } catch {
    /* none */
  }
  for (const id of triggered) {
    const t = await reader.getTransaction({ hash: id });
    console.log(
      `  payout tx ${id}\n    status=${t.status} execution=${t.consensus_data?.leader_receipt?.[0]?.execution_result ?? "?"}`,
    );
  }
  await pause(10000);
}

const afterWithdraw = await snapshot();
const received = afterWithdraw.claimant - beforeWithdraw.claimant;

console.log(`
  claimant balance before  : ${gen(beforeWithdraw.claimant)} GEN
  claimant balance after   : ${gen(afterWithdraw.claimant)} GEN
  actually received        : ${gen(received)} GEN
  still owed to this wallet: ${gen(afterWithdraw.mine)} GEN
  contract holds           : ${gen(afterWithdraw.contract)} GEN
  solvent                  : ${afterWithdraw.solvent}
`);

const collectedOk = received === beforeWithdraw.mine && afterWithdraw.mine === 0n;
if (!collectedOk) failures += 1;
console.log(
  collectedOk
    ? "  ✓ the recipient's balance moved by exactly what was owed"
    : "  ✗ the refund did NOT reach the recipient",
);

/* ------------------------------------------------------------ evidence */

console.log(`\n${rule}\n  Transactions\n${rule}`);
for (const r of rows) {
  console.log(`  ${r.hash ?? "(not submitted)"}`);
  console.log(
    `    ${r.name}: exec=${r.exec}, credited ${gen(r.dCredited)} GEN${r.reason ? `, ${r.reason}` : ""}`,
  );
}
if (withdrawHash) console.log(`  ${withdrawHash}\n    withdraw: received ${gen(received)} GEN`);

console.log(
  `\n  ${failures === 0 ? "✓ every rejected claim was fully refunded and collectable" : `✗ ${failures} check(s) failed`}\n`,
);
process.exitCode = failures === 0 ? 0 : 1;
