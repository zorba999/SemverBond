import { useLayoutEffect, useRef } from "react";
import { gsap, revealHeading, revealBlocks } from "../lib/motion";

const STEPS = [
  {
    n: "01",
    color: "var(--violet)",
    title: "Write the law",
    body: "The maintainer publishes an API policy in plain language: what counts as public, what is explicitly excluded, how long a deprecation must run. Not a standard imposed on them, but their own words.",
    tag: "on-chain, versioned",
  },
  {
    n: "02",
    color: "var(--pink)",
    title: "The network grades it",
    body: "An empty policy would be a free pass, so validators score how enforceable it is before it protects anyone. A self-exempting policy scores near zero and the badge it earns is worthless.",
    tag: "gl.vm.run_nondet_unsafe",
  },
  {
    n: "03",
    color: "var(--flame)",
    title: "Someone gets broken",
    body: "A consumer files a claim naming two release refs and describing what stopped working. They post a small stake, so filing noise costs something.",
    tag: "stake to file",
  },
  {
    n: "04",
    color: "var(--mint)",
    title: "Evidence gets pinned",
    body: "The contract fetches the GitHub compare between those two refs and canonicalises it, ranking source files above CI noise before truncating. Every validator must land on byte-identical evidence.",
    tag: "gl.eq_principle.strict_eq",
  },
  {
    n: "05",
    color: "var(--acid)",
    title: "Validators judge",
    body: "Each one forms its own verdict from the policy and the diff, then compares decision fields. Breach-versus-no-breach admits no tolerance. Severity may drift one tier, never two.",
    tag: "independent verification",
  },
  {
    n: "06",
    color: "var(--ink)",
    title: "The ledger moves",
    body: "Upheld, and a slice of the bond goes to the claimant and the trust score drops. Rejected, and the stake lands in the bond it tried to take from. Either way the reasoning is on-chain.",
    tag: "settled + appealable",
  },
];

export default function HowItWorks() {
  const root = useRef(null);
  const heading = useRef(null);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      revealHeading(heading.current, { trigger: root.current });
      revealBlocks(".how__step", { trigger: ".how__steps", stagger: 0.08 });
      revealBlocks(".how__aside", { trigger: ".how__aside" });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <section className="section how" id="how" ref={root}>
      <div className="wrap">
        <div className="how__head">
          <p className="eyebrow">The mechanism</p>
          <h2 className="how__title reveal" ref={heading}>
            Six steps, one of which no other chain can do
          </h2>
        </div>

        <div className="how__steps">
          {STEPS.map((step) => (
            <article
              className="how__step reveal"
              key={step.n}
              style={{ "--accent": step.color }}
            >
              <span className="how__n">{step.n}</span>
              <h3 className="how__stepTitle">{step.title}</h3>
              <p className="how__stepBody">{step.body}</p>
              <span className="how__tag mono">{step.tag}</span>
            </article>
          ))}
        </div>

        <aside className="how__aside reveal card">
          <p className="eyebrow">Why this needs GenLayer</p>
          <p className="how__asideBody">
            A diffing tool can list what changed. It cannot tell you whether{" "}
            <em>this maintainer&rsquo;s own written rule</em> was broken. That
            is a reading of a sentence, applied to code. And whoever performs
            that reading must not be one of the two parties, or the verdict is
            worth nothing.
          </p>
          <p className="how__asideBody">
            GenLayer is the only place where a clause like{" "}
            <span className="mono how__quote">
              &ldquo;anything under internal/ is not public unless it appears in
              the docs&rdquo;
            </span>{" "}
            is executable, read by validators who have no stake in the outcome,
            with an appeal path if they get it wrong.
          </p>
        </aside>
      </div>
    </section>
  );
}
