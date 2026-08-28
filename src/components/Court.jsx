import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap, revealHeading, revealBlocks, prefersReducedMotion } from "../lib/motion";
import { adjudicate, fromAtto, getClaim } from "../lib/contract";
import { useWallet } from "../wallet/WalletProvider";
import {
  STATUS_META,
  TIER_META,
  shortAddress,
  STAGE_COPY,
} from "../lib/format";

/**
 * Every claim, and what the network decided. An open claim can be pushed
 * through adjudication from here - which is the moment the whole idea either
 * convinces someone or doesn't.
 */
export default function Court({ claims, loading, onRefresh }) {
  const root = useRef(null);
  const heading = useRef(null);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      revealHeading(heading.current, { trigger: root.current });
    }, root);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    if (loading || !claims?.length) return undefined;
    const ctx = gsap.context(() => {
      revealBlocks(".claim", { trigger: ".court__list", stagger: 0.09 });
    }, root);
    return () => ctx.revert();
  }, [loading, claims]);

  const open = claims?.filter((c) => c.status === "OPEN").length ?? 0;

  return (
    <section className="section court" id="court" ref={root}>
      <div className="wrap">
        <div className="court__head">
          <div>
            <p className="eyebrow">Docket</p>
            <h2 className="court__title reveal" ref={heading}>
              The court
            </h2>
          </div>
          <p className="court__sub">
            {open > 0 ? (
              <>
                <strong>{open}</strong> claim{open === 1 ? "" : "s"} waiting.
                Pushing one through costs nothing on StudioNet and takes about a
                minute. The contract fetches the real diff, then validators
                argue it out.
              </>
            ) : (
              <>
                Every claim here was settled by validators reading the
                maintainer&rsquo;s own policy against the real diff.
              </>
            )}
          </p>
        </div>

        {loading && (
          <div className="court__list">
            {[0, 1].map((i) => (
              <div className="claim claim--skeleton card" key={i}>
                <div className="skel skel--title" />
                <div className="skel skel--line" />
                <div className="skel skel--line" />
              </div>
            ))}
          </div>
        )}

        {!loading && !claims?.length && (
          <div className="registry__empty card">
            <p className="registry__emptyTitle">No claims yet</p>
            <p className="muted">
              Pick a package in the registry and file one.
            </p>
          </div>
        )}

        {!loading && claims?.length > 0 && (
          <div className="court__list">
            {claims.map((claim) => (
              <ClaimCard
                key={claim.claim_id}
                claim={claim}
                onRefresh={onRefresh}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function ClaimCard({ claim, onRefresh }) {
  const { isConnected, getClient, readClient } = useWallet();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(null);
  const [error, setError] = useState(null);
  const [detail, setDetail] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const verdictRef = useRef(null);

  const status = STATUS_META[claim.status] ?? STATUS_META.OPEN;
  const tier = TIER_META[claim.tier] ?? TIER_META.none;
  const settled = claim.status !== "OPEN";

  const loadDetail = async () => {
    if (detail) return;
    try {
      setDetail(await getClaim(readClient, claim.claim_id));
    } catch {
      /* detail is a bonus, not required */
    }
  };

  const run = async () => {
    const client = getClient();
    if (!client) return;
    setBusy(true);
    setError(null);
    try {
      await adjudicate(client, claim.claim_id, ({ stage: s }) => setStage(s));
      await onRefresh?.();
      // Punch the verdict in so the result reads as an event, not a re-render.
      if (verdictRef.current && !prefersReducedMotion()) {
        gsap.fromTo(
          verdictRef.current,
          { scale: 0.86, rotate: -3 },
          { scale: 1, rotate: 0, duration: 0.7, ease: "back.out(2.4)" },
        );
      }
    } catch (err) {
      setError(err?.message ?? "Adjudication failed");
    } finally {
      setBusy(false);
      setStage(null);
    }
  };

  return (
    <article
      className={`claim reveal card ${settled ? `claim--${claim.tier}` : "claim--open"}`}
    >
      <header className="claim__head">
        <div className="claim__ident">
          <span className="claim__num mono">#{claim.claim_id}</span>
          <div>
            <p className="claim__pkg">{claim.package_id}</p>
            <p className="claim__refs mono">
              {claim.base_ref} <span aria-hidden="true">→</span>{" "}
              {claim.head_ref}
              {claim.base_sha && (
                <span
                  className="claim__pinned mono"
                  title={`Tags move, commits do not. This claim was pinned at filing time to ${claim.base_sha}...${claim.head_sha} and judged against policy v${claim.policy_version_at_filing}.`}
                >
                  pinned {claim.base_sha.slice(0, 7)}…{claim.head_sha.slice(0, 7)}
                  {" · policy v"}
                  {claim.policy_version_at_filing}
                </span>
              )}
            </p>
          </div>
        </div>
        <span
          className={`sticker ${status.sticker}`}
          ref={verdictRef}
        >
          {settled ? `${claim.status} · ${tier.label}` : status.label}
        </span>
      </header>

      <p className="claim__summary">
        &ldquo;{detail?.breakage ?? claim.summary}&rdquo;
      </p>

      {settled ? (
        <div className="claim__verdict">
          <div className="claim__verdictGrid">
            <Cell label="Tier" value={tier.label} accent={tier.color} />
            <Cell label="Confidence" value={`${claim.confidence}%`} />
            <Cell
              label="Evidence"
              value={`${claim.files_seen} files · ${claim.commits_seen} commits`}
            />
            <Cell
              label="Payout (bookkeeping)"
              value={`${fromAtto(claim.payout_atto)} GEN`}
              accent={
                Number(fromAtto(claim.payout_atto)) > 0
                  ? "var(--flame)"
                  : undefined
              }
            />
          </div>

          <div className="claim__cite">
            <p className="claim__citeLabel">Clause applied</p>
            <p className="claim__citeBody">{claim.clause || "not recorded"}</p>
          </div>
          <div className="claim__cite">
            <p className="claim__citeLabel">Change relied on</p>
            <p className="claim__citeBody mono">{claim.change || "none found"}</p>
          </div>

          <button
            type="button"
            className="btn btn--sm btn--ghost claim__more"
            onClick={async () => {
              await loadDetail();
              setExpanded((v) => !v);
            }}
          >
            {expanded ? "Hide reasoning" : "Read the reasoning"}
          </button>

          {expanded && (
            <p className="claim__reasoning">
              {detail?.reasoning ?? "Loading…"}
            </p>
          )}
        </div>
      ) : (
        <div className="claim__pending">
          <p className="claim__pendingCopy">
            Not yet judged. The contract will pull the real{" "}
            <span className="mono">{claim.base_ref}…{claim.head_ref}</span> diff
            from GitHub under <span className="mono">strict_eq</span>, then put
            it to the validators.
          </p>
          <button
            type="button"
            className="btn btn--flame"
            onClick={run}
            disabled={!isConnected || busy}
          >
            {busy ? (STAGE_COPY[stage] ?? "Working…") : "Send to the validators"}
          </button>
          {!isConnected && (
            <p className="claim__hint">Connect a wallet to run it.</p>
          )}
          {busy && <div className="claim__progress" />}
          {error && <p className="claim__error">{error}</p>}
        </div>
      )}

      <footer className="claim__foot mono">
        filed by {shortAddress(claim.claimant)} · stake{" "}
        {fromAtto(claim.stake_atto)} GEN
      </footer>
    </article>
  );
}

function Cell({ label, value, accent }) {
  return (
    <div className="cell">
      <span className="cell__label">{label}</span>
      <span className="cell__value" style={accent ? { color: accent } : null}>
        {value}
      </span>
    </div>
  );
}
