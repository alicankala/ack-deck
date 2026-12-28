import "@fontsource-variable/inter";
import { registerSafeExit } from "./safeExit";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { DisplayScaleProvider } from "./DisplayScale";
import { recoverPendingRestore } from "./backupStore";
import { initUnlimitedStorage } from "./unlimitedStorage";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
const isDevPreview =
  import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("preview") === "1";

const boot = isDevPreview
  ? import("./devPreview").then(({ installDesktopDevPreview }) => installDesktopDevPreview())
  : initUnlimitedStorage().then(() => recoverPendingRestore()).then(registerSafeExit);

void boot
  .then(() => root.render(<React.StrictMode><DisplayScaleProvider><App /></DisplayScaleProvider></React.StrictMode>))
  .catch(() => root.render(<main style={{ padding: 32, color: "#eceae4", background: "#141413" }}><h1>ACKDeck verileri korunuyor</h1><p>Yarım kalan geri yükleme kurtarılamadı veya yerel depolamaya erişilemiyor. Normal kullanım güvenli şekilde durduruldu. Kurtarma kaydı silinmedi; uygulamayı yeniden açın.</p></main>));
