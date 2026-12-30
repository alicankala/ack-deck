#!/usr/bin/env node
/**
 * Zero-dependency visual verification runner for ACKDeck (desktop + mobile).
 * Launches temporary Vite dev server(s) and headless Edge/Chrome via CDP,
 * captures targeted screenshots, checks horizontal overflow & console errors,
 * and tears down every spawned process cleanly.
 *
 * Usage:
 *   node scripts/visual-check.mjs [--only=all|desktop|mobile] [--desktop-profile=primary|secondary] [--desktop-pages=home|all|home,tasks,...] [--mobile-pages=today|all|today,tasks,...] [--themes=dark,light] [--out=<dir>]
 *   node scripts/visual-check.mjs --clean [--out=<dir>]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseCliArgs, withBrowserSession } from "./cdp-harness.mjs";

const ROOT = process.cwd();
const args = parseCliArgs();
const outDir = args.out ? path.resolve(args.out) : path.join(os.tmpdir(), "ackdeck-visual-check");

if (args.clean === "true") {
  fs.rmSync(outDir, { recursive: true, force: true });
  console.log(`Cleaned: ${outDir}`);
  process.exit(0);
}

const ALL_DESKTOP_PAGES = ["home", "notes", "media", "ai", "subscriptions", "settings"];
const ALL_MOBILE_PAGES = ["today", "routine", "sports", "focus", "tasks", "notes", "subscriptions", "media", "ai", "settings"];

const DESKTOP_PAGE_LABELS = {
  home: "Ana Sayfa",
  dorm: "Ana Sayfa",
  pomodoro: "Ana Sayfa",
  scratch: "Ana Sayfa",
  calendar: "Aylık plan",
  tasks: "Görevler",
  notes: "Notlar",
  media: "Koleksiyon",
  ai: "ACK AI",
  subscriptions: "Abonelikler",
  settings: "Ayarlar",
};

const DESKTOP_PROFILES = {
  primary: { width: 2560, height: 1440, deviceScaleFactor: 1, uiScale: 125 }, // 2560x1440, Windows %100
  secondary: { width: 1707, height: 1067, deviceScaleFactor: 1.5, uiScale: 110 }, // 2560x1600, Windows %150
};
const MOBILE_VIEWPORT = { width: 414, height: 896, deviceScaleFactor: 2 }; // iPhone 11

const only = args.only || "all";
const desktopProfile = DESKTOP_PROFILES[args["desktop-profile"]] || DESKTOP_PROFILES.primary;
const themes = (args.themes || "dark,light")
  .split(",")
  .map((s) => s.trim())
  .filter((t) => t === "dark" || t === "light");
const desktopPages =
  args["desktop-pages"] === "all"
    ? ALL_DESKTOP_PAGES
    : (args["desktop-pages"] || "home")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
const mobilePages =
  args["mobile-pages"] === "all"
    ? ALL_MOBILE_PAGES
    : (args["mobile-pages"] || "today")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

async function waitForSelector(cdp, selector, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await cdp.evalJson(`return Boolean(document.querySelector(${JSON.stringify(selector)}));`);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

// Yalnızca düz renkli yüzeyler üzerindeki etiketleri ölçer.
function measureLabelContrast() {
  const rgb = value => value.match(/[\d.]+/g).map(Number);
  const luminance = channels => channels.slice(0, 3).reduce((sum, channel, index) => {
    const c = channel / 255;
    return sum + [0.2126, 0.7152, 0.0722][index] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
  const ratios = {};
  for (const item of document.querySelectorAll(
    ".media-status-chip, .media-action-btn.is-start, .media-action-btn.is-finish, .media-seasons-tag, .mobile-seasons-chip, .mobile-media-quick-btn, .mobile-ai-bubble.is-user p"
  )) {
    if (!item.getClientRects().length) continue;
    const layers = [];
    for (let el = item; el; el = el.parentElement) {
      const layer = rgb(getComputedStyle(el).backgroundColor);
      layers.unshift(layer);
      if ((layer[3] ?? 1) === 1) break;
    }
    const surface = layers.reduce((base, [r, g, b, a = 1]) =>
      [r, g, b].map((channel, i) => channel * a + base[i] * (1 - a)), [255, 255, 255]);
    const fg = luminance(rgb(getComputedStyle(item).color));
    const bg = luminance(surface);
    const key = item.className || item.parentElement.className;
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    ratios[key] = Math.min(ratios[key] ?? Infinity, Number(ratio.toFixed(2)));
  }
  return ratios;
}

async function captureTarget(cdp, { name, url, width, height, deviceScaleFactor, mobile, theme, clickLabel, readySelector, waitMs = 700, navigate = true }) {
  cdp.consoleErrors = [];
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: deviceScaleFactor ?? (mobile ? 2 : 1),
    mobile: Boolean(mobile),
  });
  if (navigate) {
    await cdp.send("Page.navigate", { url });
    if (readySelector) await waitForSelector(cdp, readySelector);
    await new Promise((r) => setTimeout(r, waitMs));
  }

  if (mobile && name.startsWith("mobile-settings-") && args.history === "true") {
    await waitForSelector(cdp, ".mobile-history");
    await cdp.evalJson("const panel=document.querySelector('.mobile-history'); panel.open=true; panel.scrollIntoView({block:'center'}); return true;");
  }
  if (!mobile && desktopProfile.uiScale) {
    await cdp.evalJson(`
      const root = document.documentElement;
      root.style.setProperty("--ui-scale", String(${desktopProfile.uiScale} / 100));
      root.dataset.uiScale = String(${desktopProfile.uiScale});
      return true;
    `);
  }

  if (clickLabel) {
    if (clickLabel === "Aylık plan") {
      await cdp.evalJson('document.querySelector(\'button[aria-label="Ana Sayfa"]\').click(); return true;');
      await waitForSelector(cdp, ".weekly-header-pill");
    }
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = ${JSON.stringify(clickLabel)} === "Aylık plan" ? document.querySelector(".weekly-header-pill:not(.is-today-return)") : document.querySelector('button[aria-label=' + JSON.stringify(${JSON.stringify(clickLabel)}) + ']');
        if (btn) btn.click();
      })()`,
      awaitPromise: false,
    });
    await new Promise((r) => setTimeout(r, 450));
    const content = {
      "Notlar": ".notes-layout",
      "Koleksiyon": ".media-search-input",
      "Ayarlar": ".settings-navigation",
    }[clickLabel];
    if (content) {
      await waitForSelector(cdp, content);
      if (!await cdp.evalJson(`return Boolean(document.querySelector(${JSON.stringify(content)}));`)) {
        throw new Error(`${clickLabel} ekranı yüklenemedi.`);
      }
    }
  }

  if (clickLabel === "Aylık plan" || name.includes("-calendar-")) await waitForSelector(cdp, ".plan-calendar");
  if (clickLabel === "ACK AI") {
    await waitForSelector(cdp, "#ai-prompt");
    if (!await cdp.evalJson('return Boolean(document.querySelector("#ai-prompt"));')) {
      throw new Error("ACK AI ekranı açılamadı.");
    }
  }

  if (theme) {
    await cdp.send("Runtime.evaluate", {
      expression: `document.documentElement.dataset.theme = ${JSON.stringify(theme)};`,
      awaitPromise: false,
    });
    await new Promise((r) => setTimeout(r, 200));
  }

  if (name.includes("-scratch-")) {
    await waitForSelector(cdp, ".scratch-trigger");
    await cdp.evalJson('document.querySelector(".scratch-trigger").click(); return true;');
    await waitForSelector(cdp, ".scratch-panel:modal");
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  if (name.includes("-pomodoro-")) {
    await waitForSelector(cdp, ".pomodoro-expand");
    await cdp.evalJson(`
      const trigger = document.querySelector(".pomodoro-expand");
      trigger.scrollIntoView({ block: "center", behavior: "instant" });
      trigger.click();
      return true;
    `);
    await waitForSelector(cdp, ".pomodoro-focus:modal");
    await new Promise(r => setTimeout(r, 300));
  }

  if (args["open-stats"] === "true" && name.includes("-media-")) {
    await waitForSelector(cdp, ".collection-stats");
    await cdp.evalJson(`
      const stats = document.querySelector(".collection-stats");
      stats.open = true;
      stats.scrollIntoView({ block: "nearest", behavior: "instant" });
      return true;
    `);
  }

  let clip;
  if (name.includes("-dorm-")) {
    await waitForSelector(cdp, ".dorm-menu-header");
    clip = await cdp.evalJson(`
      const row = document.querySelector(".dashboard-focus-dorm-row");
      row.scrollIntoView({ block: "center", behavior: "instant" });
      const title = row.querySelector(".dorm-menu-header h3").getBoundingClientRect();
      const badge = row.querySelector(".dorm-calorie-total")?.getBoundingClientRect();
      if (badge && (badge.left < title.right || badge.top >= title.bottom || badge.bottom <= title.top)) {
        throw new Error("Kalori rozeti yemek menüsü başlığının sağında değil.");
      }
      const r = row.getBoundingClientRect();
      return { x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 16, scale: 1 };
    `);
  }
  if (args["mixed-series"] === "true" && name.includes("-media-")) {
    await waitForSelector(cdp, ".mobile-series-count-badge, .media-series-count-badge");
    await cdp.evalJson(`
      const card = [...document.querySelectorAll(".media-series-card,.mobile-series-card")].find(el => el.textContent.includes("Organize İşler"));
      card.click();
      return null;
    `);
    await new Promise(r => setTimeout(r, 400));
    clip = await cdp.evalJson(`
      const card = [...document.querySelectorAll(".media-series-card,.mobile-series-card")].find(el => el.textContent.includes("Organize İşler"));
      card.scrollIntoView({block:"center",behavior:"instant"});
      const r = card.getBoundingClientRect();
      return innerWidth < 600 ? null : { x:r.left-6,y:r.top-6,width:r.width+12,height:r.height+320,scale:1 };
    `) ?? undefined;
  }
  if (args["series-menu"] === "true" && name.includes("-media-")) {
    await waitForSelector(cdp, ".mobile-series-count-badge, .media-series-count-badge");
    await cdp.evalJson('document.querySelector(".mobile-series-count-badge, .media-series-count-badge").scrollIntoView({block:"center",behavior:"instant"}); return true;');
    await waitForSelector(cdp, ".series-more");
    await cdp.evalJson('const button = document.querySelector(".series-more"); button.scrollIntoView({block:"center",behavior:"instant"}); button.click(); return true;');
    await waitForSelector(cdp, ".series-options:popover-open");
    await new Promise(r => setTimeout(r, 300));
    if (!mobile) clip = await cdp.evalJson(`
      const r = document.querySelector(".media-series-card").getBoundingClientRect();
      return { x:r.left-8, y:r.top-8, width:r.width+16, height:r.height+100, scale:1 };
    `);
  }
  if (args["open-series"] === "true" && name.includes("-media-")) {
    await waitForSelector(cdp, ".mobile-series-count-badge, .media-series-count-badge");
    await cdp.evalJson('document.querySelector(".mobile-series-count-badge, .media-series-count-badge").scrollIntoView({block:"center"});');
    await waitForSelector(cdp, ".collection-open-series");
    await cdp.evalJson('document.querySelector(".collection-open-series").click();');
    await waitForSelector(cdp, ".collection-dialog");
    if (!mobile) clip = await cdp.evalJson(`
      const r = document.querySelector(".collection-dialog").getBoundingClientRect();
      return { x:r.left-8, y:r.top-8, width:r.width+16, height:r.height+16, scale:1 };
    `);
  }
  if (["on", "off"].includes(args.history) && name.includes("-media-")) {
    await cdp.evalJson(`
      const add = document.querySelector(".mobile-media-add-btn") ??
        [...document.querySelectorAll("button")].find(b => b.textContent.includes("Yeni Kayıt Ekle"));
      add.click();
      return true;
    `);
    await waitForSelector(cdp, ".collection-history-toggle");
    if (args.history === "on") {
      await cdp.evalJson('document.querySelector(".collection-history-toggle").click(); return true;');
      await waitForSelector(cdp, ".collection-history-year");
    }
    await new Promise(r => setTimeout(r, 400));
    if (!mobile) clip = await cdp.evalJson(`
      const r = document.querySelector(".media-editor-modal").getBoundingClientRect();
      return { x:r.left-8, y:r.top-8, width:r.width+16, height:r.height+16, scale:1 };
    `);
  }

  await cdp.evalJson('document.getAnimations().filter(a => a instanceof CSSTransition).forEach(a => a.finish()); return true;');
  const contrast = await cdp.evalJson(`return (${measureLabelContrast})();`);
  const metrics = await cdp.evalJson(`
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      deviceScaleFactor: window.devicePixelRatio,
      uiScale: document.documentElement.dataset.uiScale,
      overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      theme: document.documentElement.dataset.theme || "dark",
      title: document.title
    };
  `);

  const shot = await cdp.send("Page.captureScreenshot", { format: "png", clip });
  const filePath = path.join(outDir, `${name}.png`);
  fs.writeFileSync(filePath, Buffer.from(shot.data, "base64"));
  if (name.includes("-pomodoro-")) {
    await cdp.evalJson('document.querySelector(".pomodoro-focus:modal .pomodoro-close").click(); return true;');
  }

  return {
    name,
    file: filePath,
    viewport: `${width}x${height}`,
    deviceScaleFactor: metrics?.deviceScaleFactor,
    uiScale: metrics?.uiScale,
    theme: metrics?.theme || "dark",
    overflowPx: metrics?.overflowPx ?? 0,
    contrast,
    consoleErrors: cdp.getAppErrors(),
  };
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const needDesktop = only === "all" || only === "desktop";
  const needMobile = only === "all" || only === "mobile";

  const results = await withBrowserSession({ rootDir: ROOT, needDesktop, needMobile }, async ({ cdp, desktopPort, mobilePort }) => {
    const out = [];
    if (needDesktop) {
      const desktopPreview = args.empty === "true" ? "" : "?preview=1";
      const base = `http://127.0.0.1:${desktopPort}/${desktopPreview}`;
      let loadedDesktop = false;
      for (const page of desktopPages) {
        const label = DESKTOP_PAGE_LABELS[page];
        const suffix = desktopPages.length === 1 && page === "home" ? "" : `-${page}`;
        for (const theme of themes) {
          out.push(
            await captureTarget(cdp, {
              name: `desktop${suffix}-${theme}`,
              url: base,
              width: desktopProfile.width,
              height: desktopProfile.height,
              deviceScaleFactor: desktopProfile.deviceScaleFactor,
              mobile: false,
              theme,
              clickLabel: label || undefined,
              readySelector: 'button[aria-label="Ana Sayfa"]',
              navigate: !loadedDesktop,
              waitMs: loadedDesktop ? 350 : 600,
            }),
          );
          loadedDesktop = true;
        }
      }
    }
    if (needMobile) {
      for (const page of mobilePages) {
        const suffix = mobilePages.length === 1 && page === "today" ? "" : `-${page}`;
        for (const theme of themes) {
          out.push(
            await captureTarget(cdp, {
              name: `mobile${suffix}-${theme}`,
              url: `http://127.0.0.1:${mobilePort}/?preview=1&theme=${theme}&page=${encodeURIComponent(page === "scratch" ? "today" : page)}`,
              width: MOBILE_VIEWPORT.width,
              height: MOBILE_VIEWPORT.height,
              deviceScaleFactor: MOBILE_VIEWPORT.deviceScaleFactor,
              mobile: true,
              theme,
              readySelector: page === "startup" ? ".mobile-start button" : page === "pairing" ? ".pairing-page" : ".mobile-nav",
              waitMs: 450,
            }),
          );
        }
      }
    }
    return out;
  });

  console.log(JSON.stringify({ outDir, results }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
