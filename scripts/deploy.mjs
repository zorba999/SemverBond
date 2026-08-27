/**
 * Deploy SemverBond to GenLayer StudioNet.
 *
 * StudioNet is gasless, so the deployer key needs no balance - it only signs.
 * Writes src/lib/deployment.json, which the frontend imports at build time.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import "dotenv/config";
import { createClient, createAccount } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const CONTRACT_PATH = resolve(ROOT, "contracts/semver_bond.py");
const OUT_PATH = resolve(ROOT, "src/lib/deployment.json");

function fail(message) {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
}

const privateKey = process.env.DEPLOYER_PRIVATE_KEY;
if (!privateKey || !/^0x[0-9a-fA-F]{62,66}$/.test(privateKey)) {
  fail("DEPLOYER_PRIVATE_KEY missing or malformed in .env");
}

const account = createAccount(privateKey);
const client = createClient({ chain: studionet, account });

const code = readFileSync(CONTRACT_PATH, "utf8");

console.log(`
  SemverBond deploy
  ─────────────────────────────────────────────
  network    ${studionet.name} (chainId ${studionet.id})
  rpc        ${studionet.rpcUrls.default.http[0]}
  deployer   ${account.address}
  contract   contracts/semver_bond.py (${code.length} bytes)
`);

console.log("  → submitting deploy transaction...");

const txHash = await client.deployContract({
  code,
  args: [],
});

console.log(`  → tx ${txHash}`);
console.log("  → waiting for consensus (this can take a minute)...");

const receipt = await client.waitForTransactionReceipt({
  hash: txHash,
  status: "FINALIZED",
  interval: 4000,
  retries: 80,
});

const address =
  receipt?.data?.contract_address ??
  receipt?.contract_address ??
  receipt?.to_address;

if (!address) {
  console.error("\n  Receipt (truncated):");
  console.error(JSON.stringify(receipt, null, 2).slice(0, 3000));
  fail(
    "No contract address in the receipt. A FINALIZED status does not mean " +
      "execution succeeded - check the receipt above for an execution error.",
  );
}

mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(
  OUT_PATH,
  `${JSON.stringify(
    {
      address,
      txHash,
      chainId: studionet.id,
      network: "studionet",
      deployer: account.address,
      deployedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);

console.log(`
  ✓ deployed
  ─────────────────────────────────────────────
  address    ${address}
  written    src/lib/deployment.json

  Next:  npm run seed
`);
