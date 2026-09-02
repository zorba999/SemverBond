/**
 * Wallet adapter for GenLayer.
 *
 * Two connectors behind one interface:
 *
 *   metamask  real MetaMask, driven through the GenLayer Snap. This is the
 *             connector a production dapp ships.
 *   burner    a keypair generated in the browser and kept in localStorage.
 *             StudioNet is gasless, so a burner can transact immediately
 *             with no faucet, no extension and no seed phrase. It makes the
 *             demo openable by anyone with a link.
 *
 * Everything downstream consumes `client`, `address` and `status` and never
 * learns which connector produced them.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createClient, createAccount, generatePrivateKey } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const STORAGE_KEY = "semverbond.burner.v1";
const CONNECTOR_KEY = "semverbond.connector.v1";

const WalletContext = createContext(null);

/** Read-only client. No account, so views work before anyone connects. */
export function createReadClient() {
  return createClient({ chain: studionet });
}

/**
 * Signing client for the Snap path.
 *
 * Both `provider` and `account` are required. A client built from the
 * provider alone can read and can drive the Snap handshake, but every write
 * fails with "No account set", because nothing told it which of the
 * wallet's accounts is the active one. Anywhere the selected account can
 * change, the client has to be rebuilt through here.
 */
function buildSnapClient(account) {
  return createClient({
    chain: studionet,
    provider: window.ethereum,
    account,
  });
}

function loadBurnerKey() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveBurnerKey(key) {
  try {
    window.localStorage.setItem(STORAGE_KEY, key);
  } catch {
    /* private mode - the burner just won't survive a reload */
  }
}

function rememberConnector(kind) {
  try {
    if (kind) window.localStorage.setItem(CONNECTOR_KEY, kind);
    else window.localStorage.removeItem(CONNECTOR_KEY);
  } catch {
    /* ignore */
  }
}

export function WalletProvider({ children }) {
  const [connector, setConnector] = useState(null); // 'burner' | 'metamask'
  const [address, setAddress] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | connecting | ready | error
  const [error, setError] = useState(null);

  const clientRef = useRef(null);
  const readClientRef = useRef(null);

  if (!readClientRef.current) readClientRef.current = createReadClient();

  const hasMetaMask =
    typeof window !== "undefined" && Boolean(window.ethereum?.isMetaMask);

  /* ------------------------------------------------------------ burner */

  const connectBurner = useCallback(() => {
    setStatus("connecting");
    setError(null);
    try {
      let key = loadBurnerKey();
      if (!key) {
        key = generatePrivateKey();
        saveBurnerKey(key);
      }
      const account = createAccount(key);
      clientRef.current = createClient({ chain: studionet, account });
      setAddress(account.address);
      setConnector("burner");
      setStatus("ready");
      rememberConnector("burner");
      return account.address;
    } catch (err) {
      setError(err?.message ?? "Could not create a burner wallet");
      setStatus("error");
      return null;
    }
  }, []);

  const resetBurner = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const key = generatePrivateKey();
    saveBurnerKey(key);
    const account = createAccount(key);
    clientRef.current = createClient({ chain: studionet, account });
    setAddress(account.address);
    setStatus("ready");
    return account.address;
  }, []);

  /* ---------------------------------------------------------- metamask */

  const connectMetaMask = useCallback(async () => {
    setStatus("connecting");
    setError(null);
    try {
      if (!window.ethereum) throw new Error("MetaMask is not installed");

      // Handshake client. This one only exists to install / wake the Snap
      // and let the user pick an account; it is deliberately not the client
      // we keep, because at this point there is no account to sign with.
      const handshake = createClient({
        chain: studionet,
        provider: window.ethereum,
      });
      await handshake.connect("studionet");

      const accounts = await window.ethereum.request({
        method: "eth_requestAccounts",
      });
      const account = accounts?.[0];
      if (!account) throw new Error("MetaMask returned no account");

      // A provider alone is not enough to sign: writes fail with
      // "No account set" unless the client is built with the account the
      // user actually selected. Rebuild it now that we know who that is.
      clientRef.current = buildSnapClient(account);
      setAddress(account);
      setConnector("metamask");
      setStatus("ready");
      rememberConnector("metamask");
      return account;
    } catch (err) {
      // A missing Snap or a rejected prompt should not dead-end the user.
      setError(
        err?.message?.includes("Snap")
          ? "The GenLayer Snap could not be installed. Use a burner wallet instead."
          : (err?.message ?? "MetaMask connection failed"),
      );
      setStatus("error");
      return null;
    }
  }, []);

  const disconnect = useCallback(() => {
    clientRef.current = null;
    setAddress(null);
    setConnector(null);
    setStatus("idle");
    setError(null);
    rememberConnector(null);
  }, []);

  /* Reconnect a burner silently on load - it costs nothing and needs no prompt. */
  useEffect(() => {
    let remembered = null;
    try {
      remembered = window.localStorage.getItem(CONNECTOR_KEY);
    } catch {
      /* ignore */
    }
    if (remembered === "burner" && loadBurnerKey()) connectBurner();
  }, [connectBurner]);

  /* Follow MetaMask account switches. */
  useEffect(() => {
    if (connector !== "metamask" || !window.ethereum) return undefined;
    const onAccounts = (accounts) => {
      if (!accounts?.length) {
        disconnect();
        return;
      }
      // Rebuild the client too, not just the label. Swapping the displayed
      // address while the client still holds the previous account would
      // sign as whoever was connected first.
      clientRef.current = buildSnapClient(accounts[0]);
      setAddress(accounts[0]);
    };
    window.ethereum.on?.("accountsChanged", onAccounts);
    return () => window.ethereum.removeListener?.("accountsChanged", onAccounts);
  }, [connector, disconnect]);

  const value = useMemo(
    () => ({
      address,
      connector,
      status,
      error,
      hasMetaMask,
      isConnected: status === "ready" && Boolean(address),
      chain: studionet,
      connectBurner,
      connectMetaMask,
      resetBurner,
      disconnect,
      /** Signing client. Null until a connector is live. */
      getClient: () => clientRef.current,
      /** Always available, no account required. */
      readClient: readClientRef.current,
    }),
    [
      address,
      connector,
      status,
      error,
      hasMetaMask,
      connectBurner,
      connectMetaMask,
      resetBurner,
      disconnect,
    ],
  );

  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside <WalletProvider>");
  return ctx;
}
