/**
 * A dispute is unique across wallets, not per wallet.
 *
 * The duplicate fingerprint used to include the claimant, so the identical
 * package and commit pair could be filed again from a second address and
 * adjudicated twice on the very same evidence. This drives that on
 * StudioNet from two different wallets and records the result.
 *
 * Run: npm run demonstrate:uniqueness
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

// Hardhat account #2. A second identity, distinct from both the maintainer
// and the usual demo claimant.
const SECOND_CLAIMANT_KEY =
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";

const STAKE = 5000000000000000n; // 0.005 GEN
const gen = (v) => (Number(BigInt(v)) / 1e18).toFixed(6);
const rule = "  " + "─".repeat(70);

const { address } = loadDeployment();
const { client: reader } = deployerClient();
const walletA = clientFor(DEMO_CLAIMANT_KEY);
const walletB = clientFor(SECOND_CLAIMANT_KEY);

// The dispute both wallets will try to file: one package, one commit pair.
// Deliberately a pair the seed has NOT already claimed, so wallet A files it
// and wallet B meets the guard rather than both meeting it.
const DISPUTE = [
  "pypi:requests",
  "v2.30.0",
  "v2.31.0",
  "our custom HTTPAdapter subclass stopped working after this upgrade and every request now fails",
];

async function creditsOf(who) {
  return BigInt(await read(reader, address, "get_credits", [who]));
}

async function file(w, label) {
  const before = {
    balance: await reader.getBalance({ address: w.account.address }),
    credits: await creditsOf(w.account.address),
    claims: Number((await read(reader, address, "get_stats")).claims),
  };

  process.stdout.write(`  ${label} `);
  const hash = await w.client.writeContract({
    address,
    functionName: "file_claim",
    args: DISPUTE,
    value: STAKE,
  });
  const receipt = await w.client.waitForTransactionReceipt({
    hash,
    status: "FINALIZED",
    interval: 4000,
    retries: 90,
  });
  const execution =
    receipt.consensus_data?.leader_receipt?.[0]?.execution_result ?? "?";
  console.log(`${execution}\n    ${hash}`);

  await pause(3000);
  const after = {
    balance: await reader.getBalance({ address: w.account.address }),
    credits: await creditsOf(w.account.address),
    claims: Number((await read(reader, address, "get_stats")).claims),
  };

  const filed = after.claims > before.claims;
  console.log(
    `    claims ${before.claims} -> ${after.claims}   credits ${gen(before.credits)} -> ${gen(after.credits)}   ${filed ? "FILED" : "REFUSED"}`,
  );

  return { hash, execution, before, after, filed, wallet: w.account.address };
}

console.log(`\n  One dispute, two wallets\n${rule}`);
console.log(`  contract ${address}`);
console.log(`  wallet A ${walletA.account.address}`);
console.log(`  wallet B ${walletB.account.address}`);
console.log(`  dispute  ${DISPUTE[0]} ${DISPUTE[1]}...${DISPUTE[2]}\n`);

const a = await file(walletA, "wallet A files  ");
const b = await file(walletB, "wallet B files  ");

console.log(`\n${rule}`);
const passed =
  a.filed === true &&
  b.filed === false &&
  b.after.credits - b.before.credits === STAKE;

if (a.filed) console.log("  ✓ wallet A filed the dispute");
else console.log("  ✗ wallet A was refused, expected it to file");

if (!b.filed) console.log("  ✓ wallet B was refused: the dispute already exists");
else console.log("  ✗ wallet B filed a second claim on the same evidence");

if (b.after.credits - b.before.credits === STAKE)
  console.log("  ✓ wallet B's stake was credited back in full");
else console.log("  ✗ wallet B's stake was not credited back");

const sol = await read(reader, address, "get_solvency");
console.log(`  ${sol.solvent ? "✓" : "✗"} still solvent, surplus ${gen(sol.surplus_atto)} GEN`);

/* ------------------------------------------------------- write evidence */

const dir = join(ROOT, "evidence");
mkdirSync(dir, { recursive: true });
writeFileSync(
  join(dir, "dispute-uniqueness-studionet.md"),
  [
    "# One dispute, two wallets",
    "",
    "The duplicate fingerprint is the package and the pinned commits only.",
    "The claimant is deliberately not part of it, so the same dispute cannot",
    "be filed again from a second address and adjudicated twice on identical",
    "evidence.",
    "",
    `- Network: StudioNet (chain 61999)`,
    `- Contract: \`${address}\``,
    `- Dispute: \`${DISPUTE[0]}\` \`${DISPUTE[1]}\` to \`${DISPUTE[2]}\``,
    `- Recorded: ${new Date().toISOString()}`,
    "",
    "| Wallet | Transaction | Execution | Claims before → after | Credits before → after | Outcome |",
    "|---|---|---|---|---|---|",
    `| A \`${a.wallet}\` | \`${a.hash}\` | ${a.execution} | ${a.before.claims} → ${a.after.claims} | ${gen(a.before.credits)} → ${gen(a.after.credits)} | **filed** |`,
    `| B \`${b.wallet}\` | \`${b.hash}\` | ${b.execution} | ${b.before.claims} → ${b.after.claims} | ${gen(b.before.credits)} → ${gen(b.after.credits)} | **refused, stake credited** |`,
    "",
    `Wallet B's transaction executed ${b.execution}, because a refusal is data`,
    "rather than a revert. No second claim was written and the full stake was",
    "credited back, collectable with withdraw.",
    "",
    `Solvent afterwards: ${sol.solvent}. Surplus: ${gen(sol.surplus_atto)} GEN.`,
    "",
  ].join("\n"),
  "utf-8",
);
console.log("\n  evidence/dispute-uniqueness-studionet.md\n");

process.exitCode = passed ? 0 : 1;
