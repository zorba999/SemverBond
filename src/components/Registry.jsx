import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap, revealHeading, revealBlocks } from "../lib/motion";
import { fromAtto } from "../lib/contract";
import {
  ECOSYSTEM_COLOR,
  shortAddress,
  strengthBand,
  trustColor,
} from "../lib/format";

/**
 * The registry is the product. A consumer reads one row and decides whether
 * to let this package auto-merge into their build.
 */
export default function Registry({ packages, loading, onInspect }) {
  const root = useRef(null);
  const heading = useRef(null);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      revealHeading(heading.current, { trigger: root.current });
    }, root);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    if (loading || !packages?.length) return undefined;
    const ctx = gsap.context(() => {
      revealBlocks(".pkg", { trigger: ".registry__list", stagger: 0.1 });
    }, root);
    return () => ctx.revert();
  }, [loading, packages]);

  return (
    <section className="section registry" id="registry" ref={root}>
      <div className="wrap">
        <div className="registry__head">
          <div>
            <p className="eyebrow">Live on StudioNet</p>
            <h2 className="registry__title reveal" ref={heading}>
              The registry
            </h2>
          </div>
          <p className="registry__sub">
            Three real packages. Three real disputed releases. What differs is
            the policy each maintainer wrote, and that is what moves the
            verdict.
          </p>
        </div>

        {loading && <SkeletonList />}

        {!loading && !packages?.length && (
          <div className="registry__empty card">
            <p className="registry__emptyTitle">Nothing bonded yet</p>
            <p className="muted">
              Run <span className="mono">npm run seed</span>, or stake the first
              bond below.
            </p>
          </div>
        )}

        {!loading && packages?.length > 0 && (
          <div className="registry__list">
            {packages.map((pkg) => (
              <PackageCard
                key={pkg.package_id}
                pkg={pkg}
                onInspect={onInspect}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function PackageCard({ pkg, onInspect }) {
  const [open, setOpen] = useState(false);
  const band = strengthBand(pkg.policy_strength);
  const accent = ECOSYSTEM_COLOR[pkg.ecosystem] ?? "var(--violet)";

  return (
    <article className="pkg reveal card" style={{ "--accent": accent }}>
      <div className="pkg__bar" />

      <header className="pkg__head">
        <div className="pkg__id">
          <span className="pkg__eco mono">{pkg.ecosystem}</span>
          <h3 className="pkg__name">{pkg.name}</h3>
          <span
            className={`sticker ${pkg.verified ? "sticker--mint" : "sticker--ink"}`}
            title={
              pkg.verified
                ? pkg.control_proof
                : "Owner-seeded showcase entry. Control of this package was not proven."
            }
          >
            {pkg.verified ? "control proven" : "unverified showcase"}
          </span>
        </div>
        <div
          className="pkg__trust"
          style={{ "--trust": trustColor(pkg.trust_score) }}
        >
          <span className="pkg__trustValue">{pkg.trust_score}</span>
          <span className="pkg__trustLabel">trust</span>
        </div>
      </header>

      <a
        className="pkg__repo mono"
        href={`https://github.com/${pkg.repo}`}
        target="_blank"
        rel="noreferrer noopener"
      >
        github.com/{pkg.repo} ↗
      </a>

      <div className="pkg__meter">
        <div className="pkg__meterHead">
          <span className="pkg__meterLabel">Policy strength</span>
          <span className="pkg__meterBand" style={{ color: band.color }}>
            {band.label} · {pkg.policy_strength}/100
          </span>
        </div>
        <div className="pkg__meterTrack">
          <div
            className="pkg__meterFill"
            style={{
              width: `${pkg.policy_strength}%`,
              background: band.color,
            }}
          />
        </div>
        {pkg.policy_note && (
          <p className="pkg__meterNote">
            Network&rsquo;s note: {pkg.policy_note}
          </p>
        )}
      </div>

      <dl className="pkg__facts">
        <Fact
          label="Bond (bookkeeping)"
          value={`${fromAtto(pkg.bond_atto)} GEN`}
        />
        <Fact
          label="Slashed"
          value={`${fromAtto(pkg.slashed_atto)} GEN`}
          alert={Number(fromAtto(pkg.slashed_atto)) > 0}
        />
        <Fact
          label="Claims"
          value={`${pkg.claims_upheld} upheld / ${pkg.claims_total}`}
        />
        <Fact label="Policy" value={`v${pkg.policy_version}`} />
      </dl>

      <footer className="pkg__foot">
        <span className="mono pkg__maintainer">
          {shortAddress(pkg.maintainer)}
        </span>
        <div className="pkg__actions">
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Hide policy" : "Read policy"}
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => onInspect?.(pkg)}
          >
            File a claim
          </button>
        </div>
      </footer>

      {open && (
        <pre className="pkg__policy mono">
          {pkg.policy ?? "Loading policy…"}
        </pre>
      )}
    </article>
  );
}

function Fact({ label, value, alert }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd className={alert ? "fact--alert" : ""}>{value}</dd>
    </div>
  );
}

function SkeletonList() {
  return (
    <div className="registry__list">
      {[0, 1, 2].map((i) => (
        <div className="pkg pkg--skeleton card" key={i}>
          <div className="skel skel--title" />
          <div className="skel skel--line" />
          <div className="skel skel--meter" />
          <div className="skel skel--facts" />
        </div>
      ))}
    </div>
  );
}
