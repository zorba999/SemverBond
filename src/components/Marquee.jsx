import { useEffect, useRef } from "react";
import { marquee } from "../lib/motion";

const ITEMS = [
  "1.4.0 → 1.5.0",
  "“it was only a minor”",
  "§",
  "the policy is the law",
  "no oracle",
  "strict_eq",
  "§",
  "breaking is a judgment",
  "not a test",
  "§",
];

export default function Marquee({ speed = 30, direction = -1, variant }) {
  const track = useRef(null);

  useEffect(() => {
    const tween = marquee(track.current, { speed, direction });
    return () => tween?.kill();
  }, [speed, direction]);

  return (
    <div className={`marquee ${variant ? `marquee--${variant}` : ""}`}>
      <div className="marquee__track" ref={track}>
        {[0, 1].map((copy) => (
          <div className="marquee__group" key={copy} aria-hidden={copy === 1}>
            {ITEMS.map((item, i) => (
              <span className="marquee__item" key={`${copy}-${i}`}>
                {item}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
