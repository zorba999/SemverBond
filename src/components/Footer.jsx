import { DEPLOYMENT, CONTRACT_ADDRESS } from "../lib/contract";

export default function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot__inner">
        <div className="foot__brand">
          <span className="foot__mark">§</span>
          <div>
            <p className="foot__name">SemverBond</p>
            <p className="foot__tag">
              Trustless adjudication for version numbers.
            </p>
          </div>
        </div>

        <dl className="foot__meta mono">
          <div>
            <dt>Network</dt>
            <dd>GenLayer StudioNet · {DEPLOYMENT.chainId}</dd>
          </div>
          <div>
            <dt>Contract</dt>
            <dd className="foot__addr">{CONTRACT_ADDRESS}</dd>
          </div>
          <div>
            <dt>Deployed</dt>
            <dd>{new Date(DEPLOYMENT.deployedAt).toLocaleString()}</dd>
          </div>
        </dl>

        <div className="foot__links">
          <a
            href="https://docs.genlayer.com/"
            target="_blank"
            rel="noreferrer noopener"
          >
            GenLayer docs ↗
          </a>
          <a
            href="https://semver.org/"
            target="_blank"
            rel="noreferrer noopener"
          >
            semver.org ↗
          </a>
        </div>
      </div>

      <p className="foot__note">
        Testnet demonstration. Bonds, stakes and payouts are bookkeeping held
        inside the contract, never value: StudioNet is gasless, so nothing is
        escrowed, transferred or redeemable.
      </p>
    </footer>
  );
}
