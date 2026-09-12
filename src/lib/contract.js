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

/**
 * atto -> a short human number.
 *
 * Bonds are real transfers now and sized for a testnet faucet, so most
 * amounts are well under 1 GEN. Truncating to whole units rendered every
 * one of them as "0", which read as though the bond had vanished. Shows a
 * few decimals, trims trailing zeros, and never lets a non-zero balance
 * display as a bare zero.
 */
export function fromAtto(atto, decimals = 4) {
  const value = BigInt(atto ?? 0);
  if (value === 0n) return "0";

  const negative = value < 0n;
  const magnitude = negative ? -value : value;

  const whole = magnitude / GEN;
  const frac = ((magnitude % GEN) * 10n ** BigInt(decimals)) / GEN;

  let out =
    frac === 0n
      ? whole.toString()
      : `${whole}.${frac.toString().padStart(decimals, "0").replace(/0+$/, "")}`;

  if (out === "0") out = `<0.${"0".repeat(decimals - 1)}1`;
  return negative ? `-${out}` : out;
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

/**
 * The ecosystems the contract will actually accept.
 *
 * Kept here rather than typed into the form, because the select used to
 * offer go, maven and nuget, which register_package refuses, and to omit
 * github, which it accepts. Choosing one of those meant sending a bond to
 * be told "unsupported ecosystem".
 *
 * Must match ECOSYSTEMS in contracts/semver_bond.py.
 */
export const ECOSYSTEMS = ["npm", "pypi", "crates", "github"];

/* ----------------------------------------------------------------- writes */

/**
 * Submit a write and follow it through consensus.
 *
 * `onStage` reports lifecycle transitions so the UI can narrate what the
 * network is doing instead of showing an opaque spinner - which matters
 * here, because adjudication genuinely takes a minute.
 */
async function write(client, functionName, args, onStage, value = 0n) {
  onStage?.({ stage: "signing" });

  const hash = await client.writeContract({
    address: CONTRACT_ADDRESS,
    functionName,
    args,
    // Bonds and stakes are the native value sent with the call, not an
    // argument: the contract reads gl.message.value and custodies it.
    value,
  });

  onStage?.({ stage: "submitted", hash });

  const receipt = await client.waitForTransactionReceipt({
    hash,
    status: "FINALIZED",
    interval: 3500,
    retries: 100,
  });

  // Finalization and execution are different things. A call can finalize
  // and still have failed, and on this contract a call can finalize, have
  // succeeded, and still have refused what you asked for.
  const leader = receipt?.consensus_data?.leader_receipt?.[0];
  const execution = leader?.execution_result ?? "UNKNOWN";

  onStage?.({ stage: "finalized", hash, receipt, execution });
  return { hash, receipt, execution };
}

/**
 * Collect credited value, and do not call it refunded until it lands.
 *
 * withdraw() emits the transfer as a separate transaction, so the withdraw
 * call finalizing proves nothing about whether the money arrived. This polls
 * the recipient's balance and only resolves once it has actually moved.
 */
export async function collectRefund(client, addressHex, onStage) {
  const before = await client.getBalance({ address: addressHex });
  const owedBefore = BigInt((await getCredits(client, addressHex)) ?? 0);
  if (owedBefore === 0n) return { received: 0n, owed: 0n };

  const { hash, execution } = await write(client, "withdraw", [], onStage);
  if (execution !== "SUCCESS") {
    throw new Error(`Withdraw finalized but execution was ${execution}`);
  }

  onStage?.({ stage: "settling", hash });

  // The payout is a follow-up transaction. Watch the balance, not the call.
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 3000));
    const now = await client.getBalance({ address: addressHex });
    if (now > before) {
      return { received: now - before, owed: owedBefore, hash };
    }
  }
  throw new Error(
    "Withdraw finalized but the balance has not moved yet. The payout is a separate transaction; check again shortly.",
  );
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
    ],
    onStage,
    BigInt(toAtto(form.bond)),
  );

/**
 * Ask the contract whether a claim would be accepted, before paying for it.
 *
 * file_claim refunds rather than reverting, so a refused filing still costs
 * a transaction and still finalizes successfully. Checking first means the
 * common mistakes are caught for free and the user is told which one.
 */
export const preflightClaim = (client, form) =>
  client.readContract({
    address: CONTRACT_ADDRESS,
    functionName: "preflight_claim",
    args: [
      form.packageId,
      form.baseRef.trim(),
      form.headRef.trim(),
      form.breakage.trim(),
      toAtto(form.stake),
    ],
    jsonSafeReturn: true,
  });

/**
 * Did the claim actually land?
 *
 * Two refusals cannot be caught by preflight, because both need the
 * network: refs that resolve to the same commit, and a duplicate of an
 * existing claim. Both come back as a SUCCESSFUL transaction that filed
 * nothing and refunded the stake, so the only honest way to report the
 * outcome is to look at whether the claim is there.
 */
export async function confirmClaimLanded(client, form) {
  const claims = await client.readContract({
    address: CONTRACT_ADDRESS,
    functionName: "list_claims",
    args: [""],
    jsonSafeReturn: true,
  });
  const base = form.baseRef.trim();
  const head = form.headRef.trim();
  const found = (claims ?? []).some(
    (c) =>
      c.package_id === form.packageId &&
      c.base_ref === base &&
      c.head_ref === head,
  );
  return found
    ? { ok: true }
    : {
        ok: false,
        reason:
          "the network refused it and refunded your stake, most likely a duplicate or two refs on the same commit",
      };
}

/**
 * Did the registration actually take?
 *
 * register_package refunds rather than reverting, so a refused registration
 * still finalizes as a successful transaction. The only honest confirmation
 * is that the package is now in the registry.
 */
export async function confirmPackageRegistered(client, form) {
  const packageId = `${form.ecosystem}:${form.name.trim()}`;
  const packages = await client.readContract({
    address: CONTRACT_ADDRESS,
    functionName: "list_packages",
    args: [],
    jsonSafeReturn: true,
  });
  const found = (packages ?? []).some((p) => p.package_id === packageId);
  return found
    ? { ok: true }
    : {
        ok: false,
        reason:
          "the contract refused it and credited your bond back. The usual causes are a name already registered, or the .semverbond control file not naming your address",
      };
}

export const fileClaim = (client, form, onStage) =>
  write(
    client,
    "file_claim",
    [
      form.packageId,
      form.baseRef.trim(),
      form.headRef.trim(),
      form.breakage.trim(),
    ],
    onStage,
    BigInt(toAtto(form.stake)),
  );

export const adjudicate = (client, claimId, onStage) =>
  write(client, "adjudicate", [Number(claimId)], onStage);

export const topUpBond = (client, packageId, gen, onStage) =>
  write(client, "top_up_bond", [packageId], onStage, BigInt(toAtto(gen)));

export const updatePolicy = (client, packageId, policy, onStage) =>
  write(client, "update_policy", [packageId, policy.trim()], onStage);
