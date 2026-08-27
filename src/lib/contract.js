/**
 * Thin binding over the SemverBond intelligent contract.
 *
 * Reads go through a wallet-free client so the site is fully browsable
 * before anyone connects. Writes need a signing client from the adapter.
 */
import deployment from "./deployment.json";

/**
 * The address is baked in at build time from the deploy script. Setting
 * VITE_CONTRACT_ADDRESS in the Vercel dashboard repoints the frontend at a
 * different deployment without touching the repo.
 */
export const CONTRACT_ADDRESS =
  import.meta.env.VITE_CONTRACT_ADDRESS || deployment.address;

export const DEPLOYMENT = { ...deployment, address: CONTRACT_ADDRESS };

export const GEN = 10n ** 18n;

/** GEN -> atto string, the shape the contract's string params expect. */
export function toAtto(gen) {
  const [whole, frac = ""] = String(gen).trim().split(".");
  const padded = (frac + "0".repeat(18)).slice(0, 18);
  return (BigInt(whole || "0") * GEN + BigInt(padded || "0")).toString();
}

/** atto -> a short human number. */
export function fromAtto(atto, decimals = 0) {
  const value = BigInt(atto ?? 0);
  const whole = value / GEN;
  if (decimals === 0) return whole.toString();
  const frac = ((value % GEN) * 10n ** BigInt(decimals)) / GEN;
  return `${whole}.${frac.toString().padStart(decimals, "0")}`;
}

async function read(client, functionName, args = []) {
  return client.readContract({
    address: CONTRACT_ADDRESS,
    functionName,
    args,
    jsonSafeReturn: true,
  });
}

/* ------------------------------------------------------------------ reads */

export const getStats = (client) => read(client, "get_stats");
export const listPackages = (client) => read(client, "list_packages");
export const getPackage = (client, id) => read(client, "get_package", [id]);
export const listClaims = (client, packageId = "") =>
  read(client, "list_claims", [packageId]);
export const getClaim = (client, claimId) =>
  read(client, "get_claim", [Number(claimId)]);
export const getCredits = (client, address) =>
  read(client, "get_credits", [address]);

/* ----------------------------------------------------------------- writes */

/**
 * Submit a write and follow it through consensus.
 *
 * `onStage` reports lifecycle transitions so the UI can narrate what the
 * network is doing instead of showing an opaque spinner - which matters
 * here, because adjudication genuinely takes a minute.
 */
async function write(client, functionName, args, onStage) {
  onStage?.({ stage: "signing" });

  const hash = await client.writeContract({
    address: CONTRACT_ADDRESS,
    functionName,
    args,
    value: 0n,
  });

  onStage?.({ stage: "submitted", hash });

  const receipt = await client.waitForTransactionReceipt({
    hash,
    status: "FINALIZED",
    interval: 3500,
    retries: 100,
  });

  onStage?.({ stage: "finalized", hash, receipt });
  return { hash, receipt };
}

export const registerPackage = (client, form, onStage) =>
  write(
    client,
    "register_package",
    [
      form.ecosystem,
      form.name.trim(),
      form.repo.trim(),
      form.policy.trim(),
      toAtto(form.bond),
    ],
    onStage,
  );

export const fileClaim = (client, form, onStage) =>
  write(
    client,
    "file_claim",
    [
      form.packageId,
      form.baseRef.trim(),
      form.headRef.trim(),
      form.breakage.trim(),
      toAtto(form.stake),
    ],
    onStage,
  );

export const adjudicate = (client, claimId, onStage) =>
  write(client, "adjudicate", [Number(claimId)], onStage);

export const topUpBond = (client, packageId, gen, onStage) =>
  write(client, "top_up_bond", [packageId, toAtto(gen)], onStage);

export const updatePolicy = (client, packageId, policy, onStage) =>
  write(client, "update_policy", [packageId, policy.trim()], onStage);
