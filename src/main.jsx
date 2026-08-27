import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { WalletProvider } from "./wallet/WalletProvider";

import "./styles/global.css";
import "./styles/wallet.css";
import "./styles/app.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <WalletProvider>
      <App />
    </WalletProvider>
  </StrictMode>,
);
