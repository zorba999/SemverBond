import { useEffect, useState } from "react";
import WalletButton from "../wallet/WalletButton";

const LINKS = [
  { href: "#how", label: "How" },
  { href: "#registry", label: "Registry" },
  { href: "#court", label: "Court" },
  { href: "#stake", label: "Stake" },
];

export default function Nav() {
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 20);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`nav ${stuck ? "nav--stuck" : ""}`}>
      <div className="wrap nav__inner">
        <a href="#top" className="nav__brand">
          <span className="nav__mark">§</span>
          <span className="nav__name">SemverBond</span>
        </a>

        <nav className="nav__links">
          {LINKS.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="nav__right">
          <span className="nav__chain mono">StudioNet</span>
          <WalletButton />
        </div>
      </div>
    </header>
  );
}
