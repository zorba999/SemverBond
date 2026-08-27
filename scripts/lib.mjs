/**
 * Shared plumbing for the deploy / seed / adjudicate scripts.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import "dotenv/config";
import { createClient, createAccount } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, "..");

/**
 * Hardhat's well-known account #1. Deliberately a throwaway: it exists so the
 * demo has a second identity, because the contract forbids a maintainer from
 * filing a claim against their own package.
 */
export const DEMO_CLAIMANT_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

export function loadDeployment() {
  try {
    return JSON.parse(
      readFileSync(resolve(ROOT, "src/lib/deployment.json"), "utf8"),
    );
  } catch {
    console.error("\n  ✗ No deployment found. Run: npm run deploy\n");
    process.exit(1);
  }
}

export function clientFor(privateKey) {
  const account = createAccount(privateKey);
  return { account, client: createClient({ chain: studionet, account }) };
}

export function deployerClient() {
  const key = process.env.DEPLOYER_PRIVATE_KEY;
  if (!key) {
    console.error("\n  ✗ DEPLOYER_PRIVATE_KEY missing in .env\n");
    process.exit(1);
  }
  return clientFor(key);
}

/** Retry around transient DNS/TLS/rate-limit blips on the public endpoint. */
async function resilient(fn, { attempts = 4, label = "call" } = {}) {
  let lastError;
  for (let i = 1; i <= attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const message = String(error?.message ?? error);
      const transient =
        /ETIMEDOUT|ENETUNREACH|ECONNRESET|EAI_AGAIN|fetch failed|429|-32429/i.test(
          message,
        );
      if (!transient || i === attempts) throw error;
      const backoff = 3000 * i;
      console.log(`\n     ↻ ${label} hit a transient error, retry ${i}/${attempts - 1} in ${backoff / 1000}s`);
      await pause(backoff);
    }
  }
  throw lastError;
}

/** Send a write and block until the network has decided on it. */
export async function send(client, address, functionName, args, label) {
  process.stdout.write(`  → ${label ?? functionName} ... `);
  const hash = await resilient(
    () => client.writeContract({ address, functionName, args, value: 0n }),
    { label: label ?? functionName },
  );
  const receipt = await resilient(
    () =>
      client.waitForTransactionReceipt({
        hash,
        status: "FINALIZED",
        interval: 4000,
        retries: 90,
      }),
    { label: `${label ?? functionName} receipt` },
  );
  const status = receipt?.status ?? "?";
  const result =
    receipt?.consensus_data?.leader_receipt?.[0]?.execution_result ??
    receipt?.execution_result ??
    "";
  console.log(`${status}${result ? ` / ${result}` : ""}`);
  return receipt;
}

export async function read(client, address, functionName, args = []) {
  return resilient(
    () =>
      client.readContract({
        address,
        functionName,
        args,
        jsonSafeReturn: true,
      }),
    { label: functionName },
  );
}

/** StudioNet is rate limited (60/min). Space out bursts. */
export function pause(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
