import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap, revealHeading, revealBlocks } from "../lib/motion";
import {
  registerPackage,
  fileClaim,
  preflightClaim,
  confirmClaimLanded,
  collectRefund,
  confirmPackageRegistered,
  fromAtto,
  ECOSYSTEMS,
} from "../lib/contract";
import { useWallet } from "../wallet/WalletProvider";
import { STAGE_COPY } from "../lib/format";

const SAMPLE_POLICY = `Public API means every name exported from src/index.ts and documented in the README.

Explicitly NOT public: anything under src/internal/, any name prefixed with an underscore, and the exact text of error messages.

TypeScript type-level changes are not breaking as long as runtime behaviour is unchanged.

Dropping a Node version that has reached upstream end-of-life is a MINOR release.

Removal requires a deprecation warning shipped at least two minor releases earlier.`;

export default function Stake({ packages, preselect, onDone }) {
  const root = useRef(null);
  const heading = useRef(null);
  const [tab, setTab] = useState("claim");

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      revealHeading(heading.current, { trigger: root.current });
      revealBlocks(".stake__panel", { trigger: ".stake__panel" });
    }, root);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    if (preselect) setTab("claim");
  }, [preselect]);

  return (
    <section className="section stake" id="stake" ref={root}>
      <div className="wrap stake__inner">
        <div className="stake__intro">
          <p className="eyebrow">Your turn</p>
          <h2 className="stake__title reveal" ref={heading}>
            Put something behind it
          </h2>
          <p className="stake__lede">
            A burner wallet is enough to read, but bonds and stakes are real
            transfers: the amount you send with the call is the bond, and the
            contract custodies it until it is slashed or withdrawn.
          </p>

          <div className="stake__tabs">
            <button
              type="button"
              className={`stake__tab ${tab === "claim" ? "is-on" : ""}`}
              onClick={() => setTab("claim")}
            >
              File a claim
            </button>
            <button
              type="button"
              className={`stake__tab ${tab === "register" ? "is-on" : ""}`}
              onClick={() => setTab("register")}
            >
              Bond a package
            </button>
          </div>
        </div>

        <div className="stake__panel card">
          {tab === "claim" ? (
            <ClaimForm
              packages={packages}
              preselect={preselect}
              onDone={onDone}
            />
          ) : (
            <RegisterForm onDone={onDone} />
          )}
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- shared */

function useSubmit(onDone) {
  const { isConnected, getClient } = useWallet();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  // A refused call that nonetheless succeeded: the money is credited back
  // but has NOT been sent. Kept apart from `error` so the UI can offer the
  // one action that turns it into an actual refund.
  const [refused, setRefused] = useState(null);
  const [collected, setCollected] = useState(null);

  // A ref, not the busy state, because state updates are async: two fast
  // clicks can both read busy === false and both submit. This closes the
  // window that a disabled button alone leaves open.
  const inFlight = useRef(false);

  const submit = async (action, { preflight, confirm } = {}) => {
    if (inFlight.current) return;
    const client = getClient();
    if (!client) return;

    inFlight.current = true;
    setBusy(true);
    setError(null);
    setDone(null);
    setRefused(null);
    setCollected(null);
    try {
      // Ask first where we can. A refused filing still finalizes as a
      // successful transaction, so without this the user would pay to be
      // told nothing happened.
      if (preflight) {
        setStage("checking");
        const verdict = await preflight(client);
        if (verdict && verdict.ok === false) {
          setError(`Rejected before sending: ${verdict.reason}. Nothing was submitted, so nothing was charged.`);
          return;
        }
      }

      const { hash, execution } = await action(client, ({ stage: s }) =>
        setStage(s),
      );

      // Finalized is not the same as executed successfully.
      if (execution !== "SUCCESS") {
        setError(
          `Transaction finalized, but execution failed (${execution}). Nothing was recorded.`,
        );
        await onDone?.();
        return;
      }

      // Finalized is not the same as accepted. A refused filing refunds and
      // finalizes successfully, so confirm what actually happened before
      // telling anyone it worked.
      if (confirm) {
        setStage("confirming");
        const outcome = await confirm(client);
        if (outcome && outcome.ok === false) {
          // Credited, not refunded. Saying "refunded" here would be a
          // claim about the recipient's balance that nothing has checked.
          setRefused({ reason: outcome.reason, hash });
          await onDone?.();
          return;
        }
      }

      setDone(hash);
      await onDone?.();
    } catch (err) {
      setError(err?.message ?? "Transaction failed");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setStage(null);
    }
  };

  /** Turn a credited refund into an actual one, and prove it landed. */
  const collect = async (addressHex) => {
    if (inFlight.current) return;
    const client = getClient();
    if (!client) return;

    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const { received } = await collectRefund(client, addressHex, ({ stage: s }) =>
        setStage(s),
      );
      setCollected(received);
      setRefused(null);
      await onDone?.();
    } catch (err) {
      setError(err?.message ?? "Could not collect the refund");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setStage(null);
    }
  };

  return {
    isConnected,
    busy,
    stage,
    error,
    done,
    refused,
    collected,
    submit,
    collect,
  };
}

function Status({ busy, stage, error, done, refused, collected, onCollect, address }) {
  if (busy) {
    return (
      <p className="form__status form__status--busy">
        {STAGE_COPY[stage] ?? "Working…"}
      </p>
    );
  }
  if (error) return <p className="form__status form__status--bad">{error}</p>;

  if (collected !== null && collected !== undefined) {
    return (
      <p className="form__status form__status--ok">
        Refunded {fromAtto(collected)} GEN. Your balance has moved.
      </p>
    );
  }

  if (refused) {
    return (
      <div className="form__status form__status--warn">
        <p>
          <strong>Not recorded.</strong> The transaction finalized and
          executed successfully, but the contract refused it: {refused.reason}
        </p>
        <p className="form__statusNote">
          Your stake was <strong>credited back</strong>, not sent. It is not a
          refund until it reaches your wallet.
        </p>
        <button
          type="button"
          className="btn btn--sm btn--acid"
          onClick={() => onCollect?.(address)}
        >
          Collect it
        </button>
      </div>
    );
  }

  if (done) {
    return (
      <p className="form__status form__status--ok">
        Finalized, executed and accepted ·{" "}
        <span className="mono">{done.slice(0, 18)}…</span>
      </p>
    );
  }
  return null;
}

/* ---------------------------------------------------------- claim form */

function ClaimForm({ packages, preselect, onDone }) {
  const { isConnected, busy, stage, error, done, refused, collected, submit, collect } =
    useSubmit(onDone);
  const { address } = useWallet();
  const [form, setForm] = useState({
    packageId: "",
    baseRef: "",
    headRef: "",
    breakage: "",
    stake: "0.005",
  });

  useEffect(() => {
    if (preselect?.package_id) {
      setForm((f) => ({ ...f, packageId: preselect.package_id }));
    } else if (!form.packageId && packages?.length) {
      setForm((f) => ({ ...f, packageId: packages[0].package_id }));
    }
  }, [preselect, packages]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const valid =
    form.packageId &&
    form.baseRef.trim() &&
    form.headRef.trim() &&
    form.baseRef.trim() !== form.headRef.trim() &&
    form.breakage.trim().length >= 20 &&
    Number(form.stake) >= 0.001;

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        submit((client, onStage) => fileClaim(client, form, onStage), {
          preflight: (client) => preflightClaim(client, form),
          confirm: (client) => confirmClaimLanded(client, form),
        });
      }}
    >
      <p className="form__lede">
        Name two release refs and say what stopped working. Your stake is
        returned with a payout if the network upholds you, and forfeited into
        the maintainer&rsquo;s bond if it does not.
      </p>

      <div className="field">
        <label htmlFor="claim-pkg">Package</label>
        <select id="claim-pkg" value={form.packageId} onChange={set("packageId")}>
          {(packages ?? []).map((p) => (
            <option key={p.package_id} value={p.package_id}>
              {p.package_id}
            </option>
          ))}
        </select>
      </div>

      <div className="form__pair">
        <div className="field">
          <label htmlFor="claim-base">From ref</label>
          <input
            id="claim-base"
            value={form.baseRef}
            onChange={set("baseRef")}
            placeholder="v1.4.0"
          />
        </div>
        <div className="field">
          <label htmlFor="claim-head">To ref</label>
          <input
            id="claim-head"
            value={form.headRef}
            onChange={set("headRef")}
            placeholder="v1.5.0"
          />
        </div>
      </div>
      <p className="form__hint">
        These must be real git tags. The contract fetches the actual compare
        between them from GitHub.
      </p>

      <div className="field">
        <label htmlFor="claim-breakage">What broke</label>
        <textarea
          id="claim-breakage"
          value={form.breakage}
          onChange={set("breakage")}
          placeholder="We call X(). After upgrading it throws because the signature changed. Nothing in the changelog flagged it."
        />
        <span className="hint">
          {form.breakage.trim().length} / 20 characters minimum
        </span>
      </div>

      <div className="field field--narrow">
        <label htmlFor="claim-stake">Your stake (GEN)</label>
        <input
          id="claim-stake"
          type="number"
          min="0.001"
          step="0.001"
          value={form.stake}
          onChange={set("stake")}
        />
      </div>

      <button
        type="submit"
        className="btn btn--flame"
        disabled={!isConnected || busy || !valid}
      >
        {busy ? (STAGE_COPY[stage] ?? "Working…") : "File the claim"}
      </button>
      {!isConnected && <p className="form__hint">Connect a wallet first.</p>}
      <Status
        busy={busy}
        stage={stage}
        error={error}
        done={done}
        refused={refused}
        collected={collected}
        onCollect={collect}
        address={address}
      />
    </form>
  );
}

/* ------------------------------------------------------- register form */

function RegisterForm({ onDone }) {
  const { isConnected, busy, stage, error, done, refused, collected, submit, collect } =
    useSubmit(onDone);
  const { address } = useWallet();
  const [form, setForm] = useState({
    ecosystem: "npm",
    name: "",
    repo: "",
    policy: "",
    bond: "0.05",
  });

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const valid =
    form.name.trim() &&
    /^[^/\s]+\/[^/\s]+$/.test(form.repo.trim()) &&
    form.policy.trim().length >= 60 &&
    Number(form.bond) >= 0.05;

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        submit((client, onStage) => registerPackage(client, form, onStage), {
          confirm: (client) => confirmPackageRegistered(client, form),
        });
      }}
    >
      <p className="form__lede">
        Write the rule you want to be held to. The network scores how
        enforceable it is before it protects anything. A policy that exempts
        you from everything scores near zero, and the badge is worth nothing.
      </p>

      <div className="form__pair">
        <div className="field">
          <label htmlFor="reg-eco">Ecosystem</label>
          <select id="reg-eco" value={form.ecosystem} onChange={set("ecosystem")}>
            {ECOSYSTEMS.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="reg-name">Package name</label>
          <input
            id="reg-name"
            value={form.name}
            onChange={set("name")}
            placeholder="my-library"
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="reg-repo">GitHub repo</label>
        <input
          id="reg-repo"
          value={form.repo}
          onChange={set("repo")}
          placeholder="owner/repo"
        />
      </div>

      <div className="field">
        <label htmlFor="reg-policy">API policy</label>
        <textarea
          id="reg-policy"
          value={form.policy}
          onChange={set("policy")}
          placeholder="Public API means…"
        />
        <span className="hint">
          {form.policy.trim().length} / 60 characters minimum ·{" "}
          <button
            type="button"
            className="linkish"
            onClick={() => setForm({ ...form, policy: SAMPLE_POLICY })}
          >
            use a sample
          </button>
        </span>
      </div>

      <div className="field field--narrow">
        <label htmlFor="reg-bond">Bond (GEN)</label>
        <input
          id="reg-bond"
          type="number"
          min="0.05"
          step="0.05"
          value={form.bond}
          onChange={set("bond")}
        />
        <span className="hint">10 GEN minimum</span>
      </div>

      <button
        type="submit"
        className="btn btn--violet"
        disabled={!isConnected || busy || !valid}
      >
        {busy ? (STAGE_COPY[stage] ?? "Working…") : "Stake the bond"}
      </button>
      {!isConnected && <p className="form__hint">Connect a wallet first.</p>}
      <p className="form__hint">
        Registration runs the policy grading through consensus, so it takes
        about a minute.
      </p>
      <Status
        busy={busy}
        stage={stage}
        error={error}
        done={done}
        refused={refused}
        collected={collected}
        onCollect={collect}
        address={address}
      />
    </form>
  );
}
