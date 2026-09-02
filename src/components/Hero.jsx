import { useLayoutEffect, useRef } from "react";
import {
  gsap,
  revealHeading,
  revealStickers,
  prefersReducedMotion,
} from "../lib/motion";

/**
 * The pitch, in the fewest words that still land: a version number is a
 * promise, and nobody has ever had to keep it.
 */
export default function Hero({ stats }) {
  const root = useRef(null);
  const line1 = useRef(null);
  const line2 = useRef(null);
  const line3 = useRef(null);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      revealHeading(line1.current, { delay: 0.05 });
      revealHeading(line2.current, { delay: 0.18 });
      revealHeading(line3.current, { delay: 0.31 });

      if (prefersReducedMotion()) return;

      gsap.fromTo(
        ".hero__reveal",
        { y: 26, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.8,
          ease: "power3.out",
          stagger: 0.09,
          delay: 0.55,
        },
      );

      revealStickers(".hero__sticker", { delay: 0.8 });

      // Stickers drift on scroll, at different rates, so the block breathes.
      gsap.utils.toArray(".hero__sticker").forEach((el, i) => {
        gsap.to(el, {
          yPercent: (i % 2 === 0 ? -1 : 1) * (30 + i * 14),
          ease: "none",
          scrollTrigger: {
            trigger: root.current,
            start: "top top",
            end: "bottom top",
            scrub: 0.6,
          },
        });
      });
    }, root);

    return () => ctx.revert();
  }, []);

  return (
    <section className="hero" id="top" ref={root}>
      <div className="hero__grid" aria-hidden="true" />

      <div className="wrap hero__inner">
        <p className="eyebrow hero__reveal reveal">
          Adjudicated on GenLayer · StudioNet
        </p>

        <h1 className="hero__title">
          <span className="hero__line reveal" ref={line1}>
            Your version
          </span>
          <span className="hero__line hero__line--mark reveal" ref={line2}>
            number is a
          </span>
          <span className="hero__line reveal" ref={line3}>
            promise.
          </span>
        </h1>

        <p className="hero__lede hero__reveal reveal">
          Nobody has ever had to keep it. <strong>1.5.0</strong> says
          &ldquo;nothing breaks&rdquo; and sometimes everything does, and the
          only person who gets to rule on that is the person who shipped it.
          SemverBond makes maintainers write the rule down, put a bond behind
          it, and hand the verdict to validators who have no side in the fight.
        </p>

        <div className="hero__cta hero__reveal reveal">
          <a href="#registry" className="btn btn--acid">
            See the registry
          </a>
          <a href="#how" className="btn btn--ghost">
            How it works
          </a>
        </div>

        <p className="hero__disclaimer hero__reveal reveal">
          <strong>Value-backed on a testnet.</strong> Bonds and stakes are
          native GEN sent with the call and custodied by the contract;
          settlement moves it and withdrawing transfers it out. The contract
          never mints, so what it owes always equals what it holds. The
          tokens are StudioNet testnet GEN, which is why the amounts are
          small.
        </p>

        <div className="hero__stats hero__reveal reveal">
          <Stat value={stats?.packages ?? 0} label="packages bonded" />
          <Stat value={stats?.claims ?? 0} label="claims filed" />
          <Stat value={stats?.upheld ?? 0} label="upheld by the network" />
        </div>

        <span className="hero__sticker hero__sticker--1 sticker sticker--flame">
          no oracle
        </span>
        <span className="hero__sticker hero__sticker--2 sticker sticker--violet">
          the policy is the law
        </span>
        <span className="hero__sticker hero__sticker--3 sticker sticker--mint">
          appealable
        </span>
        <span className="hero__sticker hero__sticker--4 sticker sticker--acid">
          §
        </span>
      </div>

      <div className="hero__rule" />
    </section>
  );
}

function Stat({ value, label }) {
  return (
    <div className="hero__stat">
      <span className="hero__statValue">{value}</span>
      <span className="hero__statLabel">{label}</span>
    </div>
  );
}
