import { useCallback, useEffect, useRef, useState } from "react";

import Nav from "./components/Nav";
import Hero from "./components/Hero";
import Marquee from "./components/Marquee";
import HowItWorks from "./components/HowItWorks";
import Registry from "./components/Registry";
import Court from "./components/Court";
import Stake from "./components/Stake";
import Footer from "./components/Footer";

import { useWallet } from "./wallet/WalletProvider";
import { getStats, listPackages, listClaims, getPackage } from "./lib/contract";
import { ScrollTrigger } from "./lib/motion";

export default function App() {
  const { readClient } = useWallet();

  const [stats, setStats] = useState(null);
  const [packages, setPackages] = useState([]);
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [preselect, setPreselect] = useState(null);

  // StrictMode mounts, unmounts and remounts. Re-arm on every mount, or the
  // simulated unmount leaves this false forever and every setState is dropped.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [nextStats, nextPackages, nextClaims] = await Promise.all([
        getStats(readClient),
        listPackages(readClient),
        listClaims(readClient, ""),
      ]);
      if (!mounted.current) return;
      setStats(nextStats);
      setPackages(nextPackages ?? []);
      setClaims(nextClaims ?? []);
      setLoadError(null);
    } catch (err) {
      if (mounted.current) {
        setLoadError(err?.message ?? "Could not reach StudioNet");
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [readClient]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Content arriving changes page height, which invalidates every scroll
  // trigger measured against the old layout.
  useEffect(() => {
    if (loading) return undefined;
    const id = setTimeout(() => ScrollTrigger.refresh(), 120);
    return () => clearTimeout(id);
  }, [loading, packages.length, claims.length]);

  /** Pull the full policy text on demand, then jump to the claim form. */
  const inspect = useCallback(
    async (pkg) => {
      setPreselect(pkg);
      document.getElementById("stake")?.scrollIntoView({ behavior: "smooth" });
      try {
        const full = await getPackage(readClient, pkg.package_id);
        if (!mounted.current) return;
        setPackages((prev) =>
          prev.map((p) =>
            p.package_id === pkg.package_id ? { ...p, policy: full.policy } : p,
          ),
        );
      } catch {
        /* the card falls back to its summary */
      }
    },
    [readClient],
  );

  return (
    <>
      <Nav />
      <main>
        <Hero stats={stats} />
        <Marquee speed={34} />

        {loadError && (
          <div className="wrap">
            <div className="banner">
              <strong>Can&rsquo;t reach StudioNet.</strong> {loadError}
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={refresh}
              >
                Retry
              </button>
            </div>
          </div>
        )}

        <HowItWorks />
        <Registry
          packages={packages}
          loading={loading}
          onInspect={inspect}
        />
        <Marquee speed={26} direction={1} variant="ink" />
        <Court claims={claims} loading={loading} onRefresh={refresh} />
        <Stake packages={packages} preselect={preselect} onDone={refresh} />
      </main>
      <Footer />
    </>
  );
}
