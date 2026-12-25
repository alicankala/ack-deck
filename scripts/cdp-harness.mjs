import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export function parseCliArgs(argv = process.argv.slice(2)) {
  return Object.fromEntries(
    argv.map((arg) => {
      const clean = arg.replace(/^--/, "");
      const idx = clean.indexOf("=");
      return idx === -1 ? [clean, "true"] : [clean.slice(0, idx), clean.slice(idx + 1)];
    }),
  );
}

export function findBrowser() {
  const candidates = [
    process.env.ACK_BROWSER_BIN,
    path.join(process.env["ProgramFiles(x86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.ProgramFiles || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.ProgramFiles || "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env["ProgramFiles(x86)"] || "", "Google", "Chrome", "Application", "chrome.exe"),
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("Edge veya Chrome bulunamadı (ACK_BROWSER_BIN ayarlayabilirsiniz).");
  return found;
}

export function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

export async function waitForHttp(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Sunucu zaman aşımına uğradı: ${url}`);
}

export function spawnVite(cwd, port) {
  const viteBin = path.join(cwd, "node_modules", "vite", "bin", "vite.js");
  if (fs.existsSync(viteBin)) {
    return spawn(process.execPath, [viteBin, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
      cwd,
      stdio: "ignore",
    });
  }
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  return spawn(npmCmd, ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd,
    stdio: "ignore",
    shell: process.platform === "win32",
  });
}

export function killTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      child.kill("SIGTERM");
    }
  } catch {}
}

function removeProfileDirSync(dir) {
  if (!dir || !fs.existsSync(dir)) return true;
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    return !fs.existsSync(dir);
  } catch {
    return false;
  }
}

async function removeProfileDirWithRetry(dir, attempts = 8, delayMs = 250) {
  for (let i = 0; i < attempts; i++) {
    if (removeProfileDirSync(dir)) return true;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return false;
}

export const IGNORED_NETWORK_ERROR_RE = /altinkalem|open-meteo|workers\.dev|Failed to fetch|Failed to load resource: the server responded with a status of (401|403|404|502|503|504)|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|navigator\.vibrate/i;

export class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || "CDP error"));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        const details = msg.params?.exceptionDetails;
        this.consoleErrors.push(details?.exception?.description || details?.text || "Unhandled exception");
      } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
        this.consoleErrors.push(msg.params.entry.text || "Console error");
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJson(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression: `JSON.stringify((() => { ${expression} })())`,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Evaluate error");
    }
    return res.result?.value ? JSON.parse(res.result.value) : undefined;
  }

  getAppErrors() {
    return this.consoleErrors.filter((e) => !IGNORED_NETWORK_ERROR_RE.test(e));
  }

  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

export async function withBrowserSession({ rootDir, needDesktop, needMobile }, run) {
  const browserBin = findBrowser();
  const children = [];
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "ackdeck-cdp-profile-"));
  const cleanupOnExit = () => {
    for (const child of children) killTree(child);
    removeProfileDirSync(profileDir);
  };
  process.once("exit", cleanupOnExit);

  try {
    let desktopPort = 0;
    let mobilePort = 0;
    if (needDesktop) {
      desktopPort = await getFreePort();
      children.push(spawnVite(rootDir, desktopPort));
    }
    if (needMobile) {
      mobilePort = await getFreePort();
      children.push(spawnVite(path.join(rootDir, "mobile"), mobilePort));
    }

    const cdpPort = await getFreePort();
    const browserProc = spawn(
      browserBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profileDir}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    children.push(browserProc);

    await Promise.all([
      needDesktop ? waitForHttp(`http://127.0.0.1:${desktopPort}/`) : Promise.resolve(),
      needMobile ? waitForHttp(`http://127.0.0.1:${mobilePort}/`) : Promise.resolve(),
      waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`),
    ]);

    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error("CDP page hedefi bulunamadı.");

    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");

    try {
      return await run({ cdp, desktopPort, mobilePort });
    } finally {
      cdp.close();
    }
  } finally {
    process.removeListener("exit", cleanupOnExit);
    for (const child of children) killTree(child);
    const removed = await removeProfileDirWithRetry(profileDir);
    if (!removed) {
      console.warn(`[cdp-harness] Geçici profil temizlenemedi: ${profileDir}`);
    }
  }
}
