import { useEffect, useRef, useState } from "react";
import { useWallet } from "./WalletProvider";
import { shortAddress } from "../lib/format";

export default function WalletButton() {
  const {
    address,
    connector,
    status,
    error,
    hasMetaMask,
    isConnected,
    connectBurner,
    connectMetaMask,
    resetBurner,
    disconnect,
  } = useWallet();

  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div className="wallet" ref={boxRef}>
      <button
        type="button"
        className={`btn btn--sm ${isConnected ? "btn--acid wallet__trigger--addr" : "btn--violet"}`}
        onClick={() => setOpen((v) => !v)}
        disabled={status === "connecting"}
      >
        <span className={`wallet__dot wallet__dot--${status}`} />
        {status === "connecting"
          ? "Connecting…"
          : isConnected
            ? shortAddress(address)
            : "Connect"}
      </button>

      {open && (
        <div className="wallet__panel card">
          {isConnected ? (
            <>
              <div className="wallet__row">
                <span className="wallet__label">Connector</span>
                <span className="sticker sticker--ink">
                  {connector === "burner" ? "Burner" : "MetaMask"}
                </span>
              </div>
              <div className="wallet__row">
                <span className="wallet__label">Network</span>
                <span className="mono wallet__value">StudioNet · gasless</span>
              </div>
              <button type="button" className="wallet__addr mono" onClick={copy}>
                {copied ? "copied ✓" : address}
              </button>

              {connector === "burner" && (
                <p className="wallet__note">
                  This key lives in your browser only. Clear site data and it is
                  gone. StudioNet is gasless, so it needs no funding.
                </p>
              )}

              <div className="wallet__actions">
                {connector === "burner" && (
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={resetBurner}
                  >
                    New burner
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => {
                    disconnect();
                    setOpen(false);
                  }}
                >
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="wallet__title">Pick a wallet</p>

              <button
                type="button"
                className="wallet__option"
                onClick={() => {
                  connectBurner();
                  setOpen(false);
                }}
              >
                <span className="wallet__optionName">Burner wallet</span>
                <span className="wallet__optionDesc">
                  Generated here, kept in this browser. No extension and no
                  faucet, because StudioNet is gasless. Best way to try it.
                </span>
                <span className="sticker sticker--acid">Recommended</span>
              </button>

              <button
                type="button"
                className="wallet__option"
                onClick={async () => {
                  await connectMetaMask();
                  setOpen(false);
                }}
                disabled={!hasMetaMask}
              >
                <span className="wallet__optionName">MetaMask</span>
                <span className="wallet__optionDesc">
                  {hasMetaMask
                    ? "Signs through the GenLayer Snap. Installs on first use."
                    : "Not detected in this browser."}
                </span>
              </button>

              {error && <p className="wallet__error">{error}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
