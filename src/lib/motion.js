/**
 * GSAP setup and the reveal vocabulary used across the site.
 *
 * One rule everywhere: elements start with the `.reveal` class (opacity 0 in
 * CSS) and GSAP is the only thing that ever turns them on. That way a failed
 * script never leaves the page blank-but-invisible - and reduced-motion users
 * get everything at full opacity straight from CSS.
 */
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export { gsap, ScrollTrigger };

/** Split a heading into per-word spans so words can rise independently. */
export function splitWords(el) {
  if (!el || el.dataset.split === "done") return [];
  const words = el.textContent.split(/(\s+)/);
  el.textContent = "";
  const spans = [];
  for (const word of words) {
    if (/^\s+$/.test(word)) {
      el.appendChild(document.createTextNode(word));
      continue;
    }
    const outer = document.createElement("span");
    outer.style.display = "inline-block";
    outer.style.overflow = "hidden";
    outer.style.verticalAlign = "bottom";
    const inner = document.createElement("span");
    inner.style.display = "inline-block";
    inner.textContent = word;
    outer.appendChild(inner);
    el.appendChild(outer);
    spans.push(inner);
  }
  el.dataset.split = "done";
  return spans;
}

/**
 * Always `fromTo`, never `from`.
 *
 * `gsap.from` animates to whatever the element's CURRENT value happens to be.
 * Under React StrictMode the effect runs, reverts, and runs again - and the
 * revert can leave the element at the from-state, so the second pass animates
 * 0 -> 0 and the content stays invisible forever. Stating the destination
 * explicitly makes the tween idempotent no matter how many times it runs.
 */

/** Words rise out of their own clipping box. */
export function revealHeading(el, { delay = 0, trigger } = {}) {
  if (!el) return null;
  const spans = splitWords(el);
  if (prefersReducedMotion() || spans.length === 0) return null;

  return gsap.fromTo(
    spans,
    { yPercent: 115, rotate: 4 },
    {
      yPercent: 0,
      rotate: 0,
      duration: 0.9,
      ease: "expo.out",
      stagger: 0.045,
      delay,
      scrollTrigger: trigger
        ? { trigger: trigger ?? el, start: "top 82%", once: true }
        : undefined,
    },
  );
}

/** Standard block reveal: up and in, staggered, once. */
export function revealBlocks(targets, { trigger, stagger = 0.09, y = 34, delay = 0 } = {}) {
  const items = gsap.utils.toArray(targets);
  if (!items.length || prefersReducedMotion()) return null;

  return gsap.fromTo(
    items,
    { y, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 0.8,
      ease: "power3.out",
      stagger,
      delay,
      scrollTrigger: {
        trigger: trigger ?? items[0],
        start: "top 85%",
        once: true,
      },
    },
  );
}

/**
 * Stickers pop in and settle back to the tilt their CSS gives them. The end
 * rotation is read per element, because each one is tilted differently.
 */
export function revealStickers(targets, { delay = 0, stagger = 0.11 } = {}) {
  const items = gsap.utils.toArray(targets);
  if (!items.length || prefersReducedMotion()) return null;

  const tilts = items.map((el) => {
    const rotate = window.getComputedStyle(el).rotate;
    return rotate && rotate !== "none" ? rotate : "0deg";
  });

  return gsap.fromTo(
    items,
    { scale: 0, rotate: -35, opacity: 0 },
    {
      scale: 1,
      opacity: 1,
      rotate: (i) => tilts[i],
      duration: 0.7,
      ease: "back.out(2.2)",
      stagger,
      delay,
    },
  );
}

/** Count a number up when it scrolls into view. */
export function countUp(el, value, { suffix = "", duration = 1.2 } = {}) {
  if (!el) return null;
  const target = Number(value) || 0;
  if (prefersReducedMotion()) {
    el.textContent = `${target}${suffix}`;
    return null;
  }
  const state = { n: 0 };
  return gsap.to(state, {
    n: target,
    duration,
    ease: "power2.out",
    onUpdate: () => {
      el.textContent = `${Math.round(state.n)}${suffix}`;
    },
    scrollTrigger: { trigger: el, start: "top 90%", once: true },
  });
}

/** Infinite marquee that respects reduced motion. */
export function marquee(el, { speed = 26, direction = -1 } = {}) {
  if (!el || prefersReducedMotion()) return null;
  const distance = el.scrollWidth / 2;
  gsap.set(el, { x: direction < 0 ? 0 : -distance });
  return gsap.to(el, {
    x: direction < 0 ? -distance : 0,
    duration: speed,
    ease: "none",
    repeat: -1,
  });
}
