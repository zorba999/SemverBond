/**
 * Check the deployed contract's solvency invariant against real balances.
 *
 * The direct tests prove the ledger conserves value, but they cannot prove
 * custody: the direct VM does not credit a contract's native balance when a
 * payable call carries value. This closes that gap against the real chain.
 */
import { loadDeployment, deployerClient, read } from "./lib.mjs";

const { address } = loadDeployment();
const { client } = deployerClient();

const s = await read(client, address, "get_solvency");
const onChain = await client.getBalance({ address });

const gen = (v) => (Number(BigInt(v)) / 1e18).toFixed(6).padStart(14);

const custodied = BigInt(s.custodied_atto);
const owed = BigInt(s.owed_atto);

console.log(`
  SemverBond solvency
  ─────────────────────────────────────────────
  contract              ${address}
  accounting            ${s.accounting}

  balance (RPC)         ${gen(onChain)} GEN
  custodied (contract)  ${gen(custodied)} GEN
  owed                  ${gen(owed)} GEN
    in bonds            ${gen(s.locked_in_bonds_atto)} GEN
    to claimants        ${gen(s.owed_to_claimants_atto)} GEN
  surplus               ${gen(custodied - owed)} GEN
`);

const problems = [];
if (custodied < owed) problems.push("contract owes more than it holds");
if (onChain !== custodied)
  problems.push(`RPC balance ${onChain} != contract's own view ${custodied}`);
if (!s.solvent) problems.push("contract reports itself insolvent");

if (problems.length) {
  console.error("  ✗ SOLVENCY FAILED");
  for (const p of problems) console.error(`    - ${p}`);
  process.exit(1);
}
console.log("  ✓ solvent: every obligation is backed by custodied value\n");
