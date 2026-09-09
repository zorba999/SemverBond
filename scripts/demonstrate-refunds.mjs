/**
 * StudioNet demonstration of every rejected-claim condition.
 *
 * Drives each way a claim can be refused, with real value attached, and
 * records for every one: the finalized transaction hash, the execution
 * result, the claimant's balance before and after, the contract's balance
 * before and after, and the accounting reads either side. Then it collects
 * the accumulated credits and checks the wallet actually received them.
 *
 * A finalized transaction is never taken as proof that a refund arrived.
 * The only proof accepted here is the recipient's balance.
 *
 * The run writes its results to evidence/, which is committed. A script
 * that could produce evidence is not evidence; the output is.
 *
 * Run: npm run demonstrate:refunds
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  ROOT,
  loadDeployment,
  deployerClient,
  clientFor,
  DEMO_CLAIMANT_KEY,
  read,
  pause,
} from "./lib.mjs";

const { address } = loadDeployment();
const { client: reader, account: maintainerAccount } = deployerClient();
const { client, account } = clientFor(DEMO_CLAIMANT_KEY);

const STAKE = 5000000000000000n; // 0.005 GEN
const DUST = 1n;
const gen = (v) => (Number(BigInt(v)) / 1e18).toFixed(6);
const rule = "  " + "─".repeat(74);

const BREAKAGE =
  "our build broke after this upgrade and we can no longer call the documented entry point";

/** Every way a claim can be refused, and how to provoke it. */
const CONDITIONS = [
  {
    name: "invalid package id",
    args: ["npm:definitely-not-registered", "v1.0.0", "v1.1.0", BREAKAGE],
    value: STAKE,
  },
  {
    name: "self-claim",
    args: ["github:SemverBond", "v1.0.0", "v1.1.0", BREAKAGE],
    value: STAKE,
    asMaintainer: true,
  },
  {
    name: "identical refs",
    args: ["pypi:requests", "v2.31.0", "v2.31.0", BREAKAGE],
    value: STAKE,
  },
  {
    name: "empty ref",
    args: ["pypi:requests", "", "v2.32.0", BREAKAGE],
    value: STAKE,
  },
  {
    name: "insufficient stake",
    args: ["pypi:requests", "v2.31.0", "v2.32.0", BREAKAGE],
    value: DUST,
  },
  {
    name: "short breakage",
    args: ["pypi:requests", "v2.31.0", "v2.32.0", "broke"],
    value: STAKE,
  },
  {
    name: "duplicate claim",
    args: ["pypi:requests", "v2.31.0", "v2.32.0", BREAKAGE],
    value: STAKE,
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
  },
];

async function snapshot() {
  const [contract, claimant, maintainer, sol, mine] = await Promise.all([
    reader.getBalance({ address }),
    reader.getBalance({ address: account.address }),
    reader.getBalance({ address: maintainerAccount.address }),
    read(reader, address, "get_solvency"),
    read(reader, address, "get_credits", [account.address]),
  ]);
  return {
    contract,
    claimant,
    maintainer,
    owed: BigInt(sol.owed_atto),
    locked: BigInt(sol.locked_in_bonds_atto),
    credited: BigInt(sol.owed_to_claimants_atto),
    mine: BigInt(mine),
    solvent: sol.solvent,
  };
}

console.log(`\n  Rejected-claim conditions on StudioNet\n${rule}`);
console.log(`  contract  ${address}`);
console.log(`  claimant  ${account.address}\n`);
console.log(
  `  ${"condition".padEnd(22)}${"exec".padEnd(9)}${"payer Δ".padEnd(13)}${"contract Δ".padEnd(13)}credited Δ`,
);
console.log(rule);

const records = [];
let failures = 0;
let expectedCredits = 0n;

for (const c of CONDITIONS) {
  const before = await snapshot();

  let hash = null;
  let exec = "?";
  let note = "";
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
    note = String(e).slice(0, 80);
  }

  await pause(2500);
  const after = await snapshot();

  // Whoever signed is the one whose wallet paid, and whose credit should rise.
  const payerBefore = c.asMaintainer ? before.maintainer : before.claimant;
  const payerAfter = c.asMaintainer ? after.maintainer : after.claimant;

  const dPayer = payerAfter - payerBefore;
  const dContract = after.contract - before.contract;
  const dCredited = after.credited - before.credited;
  const dMine = after.mine - before.mine;

  const expectMine = c.asMaintainer ? 0n : c.value;
  const ok =
    exec === "SUCCESS" &&
    dCredited === c.value &&
    dMine === expectMine &&
    dContract === c.value &&
    after.solvent === true;

  if (!c.asMaintainer) expectedCredits += c.value;
  if (!ok) failures += 1;

  console.log(
    `  ${(ok ? "✓ " : "✗ ") + c.name.padEnd(20)}${exec.padEnd(9)}${gen(dPayer).padEnd(13)}${gen(dContract).padEnd(13)}${gen(dCredited)}`,
  );

  records.push({
    condition: c.name,
    signer: c.asMaintainer ? "maintainer" : "claimant",
    attached_atto: c.value.toString(),
    tx: hash,
    execution: exec,
    note,
    claimant_balance_before: before.claimant.toString(),
    claimant_balance_after: after.claimant.toString(),
    contract_balance_before: before.contract.toString(),
    contract_balance_after: after.contract.toString(),
    owed_before: before.owed.toString(),
    owed_after: after.owed.toString(),
    locked_before: before.locked.toString(),
    locked_after: after.locked.toString(),
    credited_before: before.credited.toString(),
    credited_after: after.credited.toString(),
    solvent_after: after.solvent,
    passed: ok,
  });
}

/* ------------------------------------------------- collect what is owed */

console.log(`\n${rule}\n  Collecting the credited refunds\n${rule}`);

const beforeWithdraw = await snapshot();
console.log(`  owed to this claimant : ${gen(beforeWithdraw.mine)} GEN`);

let withdrawRecord = null;
if (beforeWithdraw.mine > 0n) {
  const withdrawHash = await client.writeContract({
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
  const withdrawExec =
    r.consensus_data?.leader_receipt?.[0]?.execution_result ?? "?";
  console.log(`  withdraw ${withdrawHash}\n  execution=${withdrawExec}`);

  // The payout is emitted as its own transaction, so the withdraw call
  // finalizing proves nothing about whether the money moved.
  let payouts = [];
  try {
    const ids = await client.getTriggeredTransactionIds({ hash: withdrawHash });
    for (const id of ids) {
      const t = await reader.getTransaction({ hash: id });
      const pe = t.consensus_data?.leader_receipt?.[0]?.execution_result ?? "?";
      payouts.push({ tx: id, status: t.status, execution: pe });
      console.log(`  payout tx ${id}\n    status=${t.status} execution=${pe}`);
    }
  } catch {
    /* none reported */
  }

  await pause(10000);
  const afterWithdraw = await snapshot();
  const received = afterWithdraw.claimant - beforeWithdraw.claimant;

  console.log(`
  claimant before : ${gen(beforeWithdraw.claimant)} GEN
  claimant after  : ${gen(afterWithdraw.claimant)} GEN
  received        : ${gen(received)} GEN
  still owed      : ${gen(afterWithdraw.mine)} GEN
  contract holds  : ${gen(afterWithdraw.contract)} GEN
  solvent         : ${afterWithdraw.solvent}
`);

  const collectedOk =
    received === beforeWithdraw.mine && afterWithdraw.mine === 0n;
  if (!collectedOk) failures += 1;
  console.log(
    collectedOk
      ? "  ✓ the recipient's balance moved by exactly what was owed"
      : "  ✗ the refund did NOT reach the recipient",
  );

  withdrawRecord = {
    tx: withdrawHash,
    execution: withdrawExec,
    payout_transactions: payouts,
    owed_before_atto: beforeWithdraw.mine.toString(),
    claimant_balance_before: beforeWithdraw.claimant.toString(),
    claimant_balance_after: afterWithdraw.claimant.toString(),
    received_atto: received.toString(),
    still_owed_atto: afterWithdraw.mine.toString(),
    contract_balance_after: afterWithdraw.contract.toString(),
    solvent_after: afterWithdraw.solvent,
    passed: collectedOk,
  };
}

/* ------------------------------------------------------- write evidence */

const final = await snapshot();
const result = {
  network: "studionet",
  chain_id: 61999,
  contract: address,
  claimant: account.address,
  recorded_at: new Date().toISOString(),
  all_passed: failures === 0,
  conditions: records,
  withdrawal: withdrawRecord,
  final_state: {
    contract_balance: final.contract.toString(),
    owed: final.owed.toString(),
    solvent: final.solvent,
  },
};

const dir = join(ROOT, "evidence");
mkdirSync(dir, { recursive: true });
writeFileSync(
  join(dir, "rejected-claims-studionet.json"),
  JSON.stringify(result, null, 2) + "\n",
  "utf-8",
);

/* A readable version, so the evidence can be checked without running code. */
const md = [];
md.push("# Rejected-claim evidence, StudioNet");
md.push("");
md.push("Produced by `npm run demonstrate:refunds`. Every row is a real");
md.push("transaction; the hashes are checkable on the explorer.");
md.push("");
md.push(`- Network: StudioNet (chain 61999)`);
md.push(`- Contract: \`${address}\``);
md.push(`- Claimant: \`${account.address}\``);
md.push(`- Recorded: ${result.recorded_at}`);
md.push(`- Result: **${failures === 0 ? "all conditions passed" : `${failures} failed`}**`);
md.push("");
md.push("## Each rejection condition");
md.push("");
md.push(
  "A rejected claim must execute successfully, credit the full attached amount back, and leave the bond ledger untouched.",
);
md.push("");
md.push(
  "| Condition | Execution | Attached | Claimant before → after | Contract before → after | Owed before → after | Solvent |",
);
md.push("|---|---|---|---|---|---|---|");
for (const r of records) {
  md.push(
    `| ${r.condition}${r.passed ? "" : " ⚠"} | ${r.execution} | ${gen(r.attached_atto)} | ${gen(r.claimant_balance_before)} → ${gen(r.claimant_balance_after)} | ${gen(r.contract_balance_before)} → ${gen(r.contract_balance_after)} | ${gen(r.owed_before)} → ${gen(r.owed_after)} | ${r.solvent_after} |`,
  );
}
md.push("");
md.push("### Transaction hashes");
md.push("");
for (const r of records) {
  md.push(`- **${r.condition}** — \`${r.tx}\` (${r.execution})`);
}
md.push("");

if (withdrawRecord) {
  md.push("## Collecting the credited refunds");
  md.push("");
  md.push(
    "`withdraw` emits the payout as a separate transaction, so its own finalization proves nothing. What proves the refund is the recipient's balance.",
  );
  md.push("");
  md.push(`- withdraw tx: \`${withdrawRecord.tx}\` (${withdrawRecord.execution})`);
  for (const p of withdrawRecord.payout_transactions) {
    // A plain value transfer runs no contract code, so it carries no leader
    // receipt and reports no execution result. Status 7 is FINALIZED; the
    // balance change below is what actually proves it landed.
    const status = p.status === 7 ? "7 (FINALIZED)" : String(p.status);
    const exec = p.execution === "?" ? "n/a, a plain transfer runs no code" : p.execution;
    md.push(`- payout tx: \`${p.tx}\` — status ${status}, execution ${exec}`);
  }
  md.push(`- owed before: **${gen(withdrawRecord.owed_before_atto)} GEN**`);
  md.push(
    `- claimant balance: **${gen(withdrawRecord.claimant_balance_before)} → ${gen(withdrawRecord.claimant_balance_after)} GEN**`,
  );
  md.push(`- actually received: **${gen(withdrawRecord.received_atto)} GEN**`);
  md.push(`- still owed after: ${gen(withdrawRecord.still_owed_atto)} GEN`);
  md.push(`- contract holds: ${gen(withdrawRecord.contract_balance_after)} GEN`);
  md.push(`- solvent: ${withdrawRecord.solvent_after}`);
  md.push("");
}

md.push("## Final state");
md.push("");
md.push(`- contract balance: ${gen(final.contract)} GEN`);
md.push(`- owed: ${gen(final.owed)} GEN`);
md.push(`- solvent: ${final.solvent}`);
md.push("");
writeFileSync(join(dir, "rejected-claims-studionet.md"), md.join("\n"), "utf-8");

console.log(`\n${rule}`);
console.log("  evidence/rejected-claims-studionet.md");
console.log("  evidence/rejected-claims-studionet.json");
console.log(
  `\n  ${failures === 0 ? "✓ every rejected claim was fully refunded and collectable" : `✗ ${failures} check(s) failed`}\n`,
);
process.exitCode = failures === 0 ? 0 : 1;
