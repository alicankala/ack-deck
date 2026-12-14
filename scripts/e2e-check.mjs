#!/usr/bin/env node
/**
 * Zero-dependency interactive E2E smoke runner for ACKDeck (desktop + mobile).
 * Runs critical click / fill / modal / save / navigation flows inside headless Edge via CDP
 * with zero extra npm packages and zero extra LLM turns.
 *
 * Usage:
 *   node scripts/e2e-check.mjs [--only=all|desktop|mobile]
 */
import { parseCliArgs, withBrowserSession } from "./cdp-harness.mjs";

const ROOT = process.cwd();
const args = parseCliArgs();
const only = args.only || "all";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cdp, checkExpr, label, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await cdp.evalJson(`return Boolean(${checkExpr});`);
    if (ok) return;
    await sleep(100);
  }
  throw new Error(`Zaman aşımı (${label})`);
}

async function clickSelector(cdp, selector, label = selector) {
  await waitFor(cdp, `document.querySelector(${JSON.stringify(selector)})`, label);
  const clicked = await cdp.evalJson(`
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.click();
    return true;
  `);
  if (!clicked) throw new Error(`Tıklanamadı: ${label}`);
  await sleep(180);
}

async function clickButtonText(cdp, text, scopeSelector = "body") {
  await waitFor(
    cdp,
    `Array.from((document.querySelector(${JSON.stringify(scopeSelector)}) || document).querySelectorAll("button")).some(b => !b.disabled && (b.textContent || "").trim().includes(${JSON.stringify(text)}))`,
    `buton: ${text}`,
  );
  const ok = await cdp.evalJson(`
    const root = document.querySelector(${JSON.stringify(scopeSelector)}) || document;
    const btn = Array.from(root.querySelectorAll("button")).find(
      b => !b.disabled && (b.textContent || "").trim().includes(${JSON.stringify(text)})
    );
    if (!btn) return false;
    btn.scrollIntoView({ block: "center" });
    btn.click();
    return true;
  `);
  if (!ok) throw new Error(`Buton tıklanamadı: ${text}`);
  await sleep(180);
}

async function fillControl(cdp, selector, value) {
  await waitFor(cdp, `document.querySelector(${JSON.stringify(selector)})`, `alan: ${selector}`);
  const ok = await cdp.evalJson(`
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    el.focus();
    if (setter) setter.call(el, ${JSON.stringify(String(value))});
    else el.value = ${JSON.stringify(String(value))};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `);
  if (!ok) throw new Error(`Alan doldurulamadı: ${selector}`);
  await sleep(100);
}

async function assertNoOverflowAndErrors(cdp, contextLabel) {
  const overflowPx = await cdp.evalJson(`
    return Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
  `);
  if (overflowPx > 0) {
    throw new Error(`${contextLabel}: yatay taşma (${overflowPx}px)`);
  }
  const errs = cdp.getAppErrors();
  if (errs.length > 0) {
    throw new Error(`${contextLabel}: JS hatası -> ${errs.join(" | ")}`);
  }
}

async function runFlow(cdp, name, fn) {
  cdp.consoleErrors = [];
  const start = Date.now();
  try {
    await fn();
    await assertNoOverflowAndErrors(cdp, name);
    return { name, ok: true, ms: Date.now() - start };
  } catch (err) {
    return {
      name,
      ok: false,
      ms: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkCollection(cdp, port, mobile) {
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/?preview=1&theme=dark&page=media` });
  if (!mobile) await clickSelector(cdp, 'button[aria-label="Koleksiyon"]');
  if (mobile) {
    await clickSelector(cdp, ".mobile-media-add-btn");
    await waitFor(cdp, 'document.querySelector(".ack-task-form select")?.value === "planned"', "Varsayılan Listemde");
    await fillControl(cdp, ".ack-task-form input[required]", "E2E Mobil Film");
    await clickSelector(cdp, '.ack-task-form button[type="submit"]');
    await waitFor(cdp, 'document.body.innerText.includes("E2E Mobil Film") && !document.querySelector(".ack-task-form")', "Mobil film kaydı");
  }
  const actions = mobile ? ".mobile-media-row-item.is-type-series .collection-quick" : ".media-list-row.is-type-series .media-list-actions";
  await clickButtonText(cdp, "+1 Bölüm", actions);
  await clickButtonText(cdp, "Bitir", actions);
  await waitFor(cdp, 'document.querySelector("form:has(.collection-summary) select")?.value === "completed"', "Diziyi bitirme");
  await clickButtonText(cdp, "Vazgeç", "form:has(.collection-summary)");
  const openSeries = async () => {
    if (mobile) await clickSelector(cdp, ".mobile-media-row-item.is-type-series");
    else {
      // The row menu closes on scroll. Finish scrolling before opening it.
      const selector = ".media-list-row.is-type-series .media-more-btn";
      await waitFor(cdp, `document.querySelector("${selector}")`, "Dizi menüsü");
      await cdp.evalJson(`document.querySelector("${selector}").scrollIntoView({ block: "center", behavior: "instant" });`);
      await sleep(120);
      await cdp.evalJson(`document.querySelector("${selector}").click();`);
      await clickButtonText(cdp, "Düzenle", ".media-row-menu");
    }
  };
  await openSeries();
  const height = await cdp.evalJson(`
    const original = window.fetch;
    window.fetch = async (url, options) => {
      if (String(url).includes("/api/media-search")) return Response.json({ results: [] });
      if (String(url).includes("/api/media-rating")) return Response.json({ ok: true, rating: 8.7 });
      return original(url, options);
    };
    return document.querySelector(".collection-footer").parentElement.offsetHeight;
  `);
  await clickButtonText(cdp, "IMDb güncelle", ".collection-footer");
  await waitFor(cdp, 'document.querySelector(".collection-footer .ok")?.innerText.includes("Bilgiler güncel")', "Güncel bilgisi");
  await waitFor(cdp, `document.querySelector(".collection-footer").parentElement.offsetHeight === ${height} &&
    document.querySelector(".collection-footer").scrollWidth <= document.querySelector(".collection-footer").clientWidth`, "Bildirim alanı sabit");
  await clickButtonText(cdp, "Düzenle", ".collection-footer");
  await fillControl(cdp, ".collection-year input", "2022-2026");
  await cdp.evalJson(`
    const status = document.querySelector("form:has(.collection-summary) select");
    status.value = "completed";
    status.dispatchEvent(new Event("change", { bubbles: true }));
  `);
  const score = 'form:has(.collection-summary) input[type="number"][max="10"]:not(.collection-score input)';
  await fillControl(cdp, score, "9.5");
  await clickSelector(cdp, ".collection-scores summary");
  await fillControl(cdp, "#season-score-1", "8");
  await waitFor(cdp, 'document.querySelector(".collection-scores summary").innerText.includes("8.4")', "Sezon ortalaması");
  await clickSelector(cdp, 'form:has(.collection-summary) button[type="submit"]');
  await waitFor(cdp, '!document.querySelector(".collection-summary")', "Dizi kaydedildi");
  await openSeries();
  await waitFor(cdp, `document.querySelector(${JSON.stringify(score)})?.value === "9.5"`, "Kişisel puan korundu");
  await waitFor(cdp, 'document.querySelector(".collection-facts").innerText.includes("2022-2026") && document.querySelector("#season-score-1").value === "8"', "Dizi bilgileri korundu");
  await clickButtonText(cdp, "Vazgeç", "form:has(.collection-summary)");
  await clickSelector(cdp, mobile ? ".mobile-series-card" : ".media-series-card");
  await waitFor(cdp, 'document.querySelector(".mobile-series-count-badge, .media-series-count-badge")?.innerText.includes("1/3")', "Eksik film dahil seri sayısı");
  await clickSelector(cdp, ".collection-open-series");
  await waitFor(cdp, 'document.querySelectorAll(".collection-movies button").length === 1', "Tek eksik film");
  await clickSelector(cdp, ".collection-movies button");
  await waitFor(cdp, 'document.querySelector(".collection-dialog [role=status]")?.innerText.includes("eklendi") && !document.querySelector(".collection-movies button")', "İzleme listesine kayıt");
  await clickSelector(cdp, ".collection-dialog .collection-heading button");
  await waitFor(cdp, '!document.querySelector(".collection-open-series")', "Tam seride ekleme gizli");
}

async function runDesktopFlows(cdp, port) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 2048,
    height: 1152,
    deviceScaleFactor: 1.25,
    mobile: false,
  });
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  await waitFor(cdp, `document.querySelector('button[aria-label="Ana Sayfa"]')`, "desktop sidebar");
  await sleep(300);

  const results = [];

  results.push(
    await runFlow(cdp, "desktop-task-create-and-complete", async () => {
      await clickSelector(cdp, 'button[aria-label="Ana Sayfa"]', "Ana Sayfa sekmesi");
      await clickSelector(cdp, ".task-create-main", "Yeni görev butonu");
      await fillControl(cdp, ".task-editor input[required]", "E2E Test Görevi");
      await clickSelector(cdp, '.task-editor button[type="submit"]', "Görevi kaydet");
      await waitFor(cdp, `!document.querySelector(".task-editor")`, "görev modalı kapanması");
      await waitFor(cdp, `document.body.innerText.includes("E2E Test Görevi")`, "yeni görev görünürlüğü");

      const toggled = await cdp.evalJson(`
        const row = Array.from(document.querySelectorAll(".dashboard-tasks-item")).find(
          el => (el.textContent || "").includes("E2E Test Görevi")
        );
        const toggle = row?.querySelector("button.task-toggle");
        if (!toggle) return false;
        toggle.click();
        return true;
      `);
      if (!toggled) throw new Error("Yeni görev tamamlandı olarak işaretlenemedi.");
      await clickButtonText(cdp, "Tamamlanan", ".dashboard-task-filters");
      await waitFor(
        cdp,
        `Array.from(document.querySelectorAll(".dashboard-tasks-item")).some(el => (el.textContent || "").includes("E2E Test Görevi") && el.classList.contains("completed"))`,
        "görev tamamlandı durumu",
      );
    }),
  );

  results.push(
    await runFlow(cdp, "desktop-note-create-and-save", async () => {
      await clickSelector(cdp, 'button[aria-label="Notlar"]', "Notlar sekmesi");
      await clickButtonText(cdp, "Yeni Not");
      await fillControl(cdp, "#note-title", "E2E Not Başlığı");
      await fillControl(cdp, ".notes-editor textarea, #note-content", "E2E otomatik içerik doğrulaması.");
      await clickButtonText(cdp, "Kaydet");
      await waitFor(
        cdp,
        `document.querySelector(".notes-list")?.textContent?.includes("E2E Not Başlığı")`,
        "kaydedilen not listede",
      );
    }),
  );

  results.push(
    await runFlow(cdp, "desktop-subscription-modal-save", async () => {
      await clickSelector(cdp, 'button[aria-label="Abonelikler"]', "Abonelikler sekmesi");
      await clickButtonText(cdp, "Yeni Abonelik");
      await fillControl(cdp, ".subscription-form input[required]", "E2E Bulut Servisi");
      await fillControl(cdp, '.subscription-form input[type="number"]', "149.9");
      await clickButtonText(cdp, "Kaydet", ".subscription-form");
      await waitFor(cdp, `!document.querySelector(".subscription-form")`, "abonelik modalı kapanması");
      await waitFor(cdp, `document.body.innerText.includes("E2E Bulut Servisi")`, "yeni abonelik görünürlüğü");
    }),
  );

  results.push(
    await runFlow(cdp, "desktop-exam-modal-save", async () => {
      await clickSelector(cdp, 'button[aria-label="Ana Sayfa"]', "Ana Sayfa sekmesi");
      await clickSelector(cdp, 'button[title="Sınav ekle veya ders programını aç"]', "Sınav/Program menüsü");
      await clickButtonText(cdp, "Sınav ekle", ".task-create-menu");
      await waitFor(cdp, `document.querySelector(".exam-dialog-modal")`, "Sınav Ekle modalı");
      await clickButtonText(cdp, "Quiz", ".exam-type-selector");
      await fillControl(cdp, ".exam-dialog-modal input[required]", "E2E Quiz Dersi");
      await clickButtonText(cdp, "Her gün hatırlat", ".ack-reminder-modes");
      await clickSelector(cdp, '.exam-dialog-modal button[type="submit"]', "Quiz kaydet");
      await waitFor(cdp, `!document.querySelector(".exam-dialog-modal")`, "Sınav Ekle modalı kapanması");
      await waitFor(cdp, `document.body.innerText.includes("[Quiz] E2E Quiz Dersi") && !document.body.innerText.includes("🎓 [Quiz] E2E Quiz Dersi") && document.body.innerText.includes("son 1 hafta")`, "yeni quiz ve günlük hatırlatma görünürlüğü");
    }),
  );

  results.push(
    await runFlow(cdp, "desktop-study-program-save", async () => {
      await clickSelector(cdp, 'button[aria-label="Ana Sayfa"]', "Ana Sayfa sekmesi");
      await clickSelector(cdp, 'button[title="Sınav ekle veya ders programını aç"]', "Sınav/Program menüsü");
      await clickButtonText(cdp, "Ders programı", ".task-create-menu");
      await waitFor(cdp, `document.querySelector(".sp-modal-list")`, "Ders Programları modalı");
      await clickButtonText(cdp, "Yeni Program", ".sp-modal-list");
      await waitFor(cdp, `document.querySelector(".sp-modal-editor")`, "Program editörü");
      await fillControl(cdp, '.sp-modal-editor input[placeholder*="Güz"]', "E2E Programı");
      await fillControl(cdp, '.sp-modal-editor input[placeholder*="Elektronik"]', "E2E Dersi");
      await cdp.evalJson(`
        const pzt = Array.from(document.querySelectorAll(".sp-weekdays button")).find(b => (b.textContent || "").trim() === "Pzt");
        if (pzt && pzt.getAttribute("aria-pressed") !== "true") pzt.click();
      `);
      await clickButtonText(cdp, "Kaydet", ".sp-modal-editor");
      await waitFor(cdp, `!document.querySelector(".sp-modal-editor")`, "Program editörü kapanması");
      await clickSelector(cdp, '.sp-modal-list button[aria-label="Kapat"]', "Ders Programları modalı kapat");
    }),
  );

  results.push(
    await runFlow(cdp, "desktop-media-modal-save", async () => {
      await clickSelector(cdp, 'button[aria-label="Koleksiyon"]', "Koleksiyon sekmesi");
      await clickButtonText(cdp, "Yeni Kayıt Ekle");
      await waitFor(cdp, `document.querySelector(".media-editor-modal")`, "Koleksiyon modalı");
      await waitFor(cdp, 'document.querySelector(".media-editor-modal select")?.value === "planned"', "Varsayılan Listemde");
      await fillControl(cdp, ".media-editor-modal input[required]", "E2E Film");
      await clickSelector(cdp, '.media-editor-modal button[type="submit"]', "Koleksiyon kaydet");
      await waitFor(cdp, `!document.querySelector(".media-editor-modal")`, "Koleksiyon modalı kapanması");
      await waitFor(cdp, `document.body.innerText.includes("E2E Film")`, "yeni koleksiyon görünürlüğü");
    }),
  );

  results.push(
    await runFlow(cdp, "desktop-nav-and-theme-switch", async () => {
      for (const label of ["Koleksiyon", "ACK AI", "Atölye", "Ayarlar", "Ana Sayfa"]) {
        await clickSelector(cdp, `button[aria-label=${JSON.stringify(label)}]`, `sekme: ${label}`);
        await sleep(220);
      }
      await clickSelector(cdp, 'button[aria-label="Ayarlar"]', "Ayarlar sekmesi");
      await clickButtonText(cdp, "Açık");
      await waitFor(cdp, `document.documentElement.dataset.theme === "light"`, "açık tema geçişi");
      await clickButtonText(cdp, "Koyu");
      await waitFor(cdp, `document.documentElement.dataset.theme === "dark"`, "koyu tema geçişi");
    }),
  );

  results.push(await runFlow(cdp, "desktop-collection-series-save", () => checkCollection(cdp, port, false)));
  return results;
}

async function runMobileFlows(cdp, port) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 414,
    height: 896,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/?preview=1&theme=dark&page=today` });
  await waitFor(cdp, `document.querySelector(".mobile-nav")`, "mobil alt menü");
  await sleep(300);

  const results = [];

  results.push(
    await runFlow(cdp, "mobile-nav-tabs", async () => {
      for (const tab of ["Rutin", "Arşiv", "Motor", "Plan"]) {
        await clickButtonText(cdp, tab, ".mobile-nav");
        await waitFor(
          cdp,
          `Array.from(document.querySelectorAll(".mobile-nav-btn.is-active")).some(b => (b.textContent || "").includes(${JSON.stringify(tab)}))`,
          `aktif sekme: ${tab}`,
        );
        if (tab === "Rutin") {
          for (const subTab of ["Odak", "Günlük"]) {
            await clickButtonText(cdp, subTab, ".plan-toggle-bar");
            await waitFor(
              cdp,
              `Array.from(document.querySelectorAll(".plan-toggle-bar .segment-btn.is-active")).some(b => (b.textContent || "").includes(${JSON.stringify(subTab)}))`,
              `aktif Rutin alt sekmesi: ${subTab}`,
            );
          }
        }
        if (tab === "Arşiv") {
          for (const subTab of ["Koleksiyon", "Abonelikler", "Notlar"]) {
            await clickButtonText(cdp, subTab, ".plan-toggle-bar");
            await waitFor(
              cdp,
              `Array.from(document.querySelectorAll(".plan-toggle-bar .segment-btn.is-active")).some(b => (b.textContent || "").includes(${JSON.stringify(subTab)}))`,
              `aktif Arşiv alt sekmesi: ${subTab}`,
            );
          }
        }
      }
    }),
  );

  results.push(
    await runFlow(cdp, "mobile-task-create-and-complete", async () => {
      await clickSelector(cdp, 'button[title="Görev Ekle"]', "Mobil görev ekle (+)");
      await fillControl(cdp, ".editor input[required]", "Mobil E2E Görevi");
      await clickButtonText(cdp, "Kaydet", ".editor");
      await waitFor(cdp, `!document.querySelector(".editor")`, "mobil görev modalı kapanması");
      await waitFor(cdp, `document.body.innerText.includes("Mobil E2E Görevi")`, "yeni mobil görev görünürlüğü");

      const toggled = await cdp.evalJson(`
        const row = Array.from(document.querySelectorAll(".mobile-task-item")).find(
          el => (el.textContent || "").includes("Mobil E2E Görevi")
        );
        const btn = row?.querySelector("button.mobile-task-toggle");
        if (!btn) return false;
        btn.click();
        return true;
      `);
      if (!toggled) throw new Error("Mobil görev tamamlandı işaretlenemedi.");
      await clickButtonText(cdp, "Tamamlanan", ".mobile-task-filters");
      await waitFor(
        cdp,
        `Array.from(document.querySelectorAll(".mobile-task-item")).some(el => (el.textContent || "").includes("Mobil E2E Görevi") && el.classList.contains("completed"))`,
        "mobil görev tamamlandı durumu",
      );
    }),
  );

  results.push(
    await runFlow(cdp, "mobile-note-create-and-save", async () => {
      await clickButtonText(cdp, "Arşiv", ".mobile-nav");
      await clickSelector(cdp, ".new-note-button", "Yeni not butonu");
      await fillControl(cdp, "#mobile-note-title", "Mobil E2E Notu");
      await fillControl(cdp, "#mobile-note-content", "Mobil önizleme E2E içerik testi.");
      await clickSelector(cdp, ".note-done", "Not kaydet");
      await waitFor(cdp, `!document.querySelector(".note-sheet")`, "not editörü kapanması");
      await waitFor(
        cdp,
        `document.querySelector(".notebook-list")?.textContent?.includes("Mobil E2E Notu")`,
        "kaydedilen mobil not listede",
      );
    }),
  );

  results.push(
    await runFlow(cdp, "mobile-exam-modal-save", async () => {
      await clickButtonText(cdp, "Plan", ".mobile-nav");
      await clickSelector(cdp, 'button[aria-label="Sınav veya ders programı ekle"]', "Mobil sınav/program menüsü");
      await clickButtonText(cdp, "Sınav ekle");
      await waitFor(cdp, `document.querySelector(".exam-dialog-modal")`, "Mobil Sınav Ekle modalı");
      const scrollCheck = await cdp.evalJson(`
        const dlg = document.querySelector(".exam-dialog-modal");
        const bodyEl = dlg.querySelector(".study-modal-body");
        const footer = dlg.querySelector(".study-dialog-actions");
        const lastInput = dlg.querySelector('input[maxlength="200"]');
        bodyEl.scrollTop = bodyEl.scrollHeight;
        const bodyRect = bodyEl.getBoundingClientRect();
        const inputRect = lastInput.getBoundingClientRect();
        const footerRect = footer.getBoundingClientRect();
        return {
          bodyLocked: document.body.style.position === "fixed",
          dialogNoDoubleScroll: dlg.scrollHeight <= dlg.clientHeight + 2,
          lastInputReachable: inputRect.bottom <= footerRect.top + 2 && inputRect.top >= bodyRect.top - 2,
          footerVisible: footerRect.bottom <= window.innerHeight + 2,
        };
      `);
      if (!scrollCheck.bodyLocked || !scrollCheck.dialogNoDoubleScroll || !scrollCheck.lastInputReachable || !scrollCheck.footerVisible) {
        throw new Error("Mobil Sınav Ekle kaydırma/kilit kontrolü başarısız: " + JSON.stringify(scrollCheck));
      }
      await clickButtonText(cdp, "Quiz", ".exam-type-selector");
      await fillControl(cdp, ".exam-dialog-modal input[required]", "Mobil E2E Quiz");
      await clickButtonText(cdp, "Her gün hatırlat", ".ack-reminder-modes");
      await clickSelector(cdp, '.exam-dialog-modal button[type="submit"]', "Mobil quiz kaydet");
      await waitFor(cdp, `!document.querySelector(".exam-dialog-modal")`, "Mobil Sınav Ekle modalı kapanması");
      await waitFor(cdp, `document.body.style.position !== "fixed"`, "Mobil Sınav Ekle sonrası gövde kilidi açılması");
      await waitFor(cdp, `document.body.innerText.includes("Mobil E2E Quiz") && document.body.innerText.includes("Son 1 hafta her gün")`, "yeni mobil quiz ve günlük hatırlatma görünürlüğü");
    }),
  );

  results.push(
    await runFlow(cdp, "mobile-study-program-save", async () => {
      await clickButtonText(cdp, "Plan", ".mobile-nav");
      await clickSelector(cdp, 'button[aria-label="Sınav veya ders programı ekle"]', "Mobil sınav/program menüsü");
      await clickButtonText(cdp, "Ders programı");
      await waitFor(cdp, `document.querySelector(".sp-modal-list")`, "Mobil Ders Programları modalı");
      await clickButtonText(cdp, "Yeni Program", ".sp-modal-list");
      await waitFor(cdp, `document.querySelector(".sp-modal-editor")`, "Mobil Program editörü");
      await fillControl(cdp, '.sp-modal-editor input[placeholder*="Güz"]', "Mobil E2E Programı");
      await fillControl(cdp, '.sp-modal-editor input[placeholder*="Elektronik"]', "Mobil E2E Dersi");
      await cdp.evalJson(`
        const pzt = Array.from(document.querySelectorAll(".sp-weekdays button")).find(b => (b.textContent || "").trim() === "Pzt");
        if (pzt && pzt.getAttribute("aria-pressed") !== "true") pzt.click();
      `);
      await clickButtonText(cdp, "Kaydet", ".sp-modal-editor");
      await waitFor(cdp, `!document.querySelector(".sp-modal-editor")`, "Mobil Program editörü kapanması");
      await clickSelector(cdp, '.sp-modal-list button[aria-label="Kapat"]', "Mobil Ders Programları modalı kapat");
    }),
  );

  results.push(
    await runFlow(cdp, "mobile-segments-and-settings", async () => {
      await clickButtonText(cdp, "Arşiv", ".mobile-nav");
      await clickButtonText(cdp, "Abonelikler", ".mobile-segmented-bar");
      await waitFor(
        cdp,
        `document.querySelector(".mobile-segmented-bar .segment-btn.is-active")?.textContent?.includes("Abonelikler")`,
        "Abonelikler segmenti",
      );
      await clickButtonText(cdp, "Motor", ".mobile-nav");
      await clickButtonText(cdp, "ACK AI", ".mobile-segmented-bar");
      await clickButtonText(cdp, "Gönder", ".mobile-segmented-bar");
      await clickSelector(cdp, 'button[aria-label="Ayarlar"], button[title="Ayarlar"]', "Mobil Ayarlar butonu");
      await waitFor(cdp, `document.querySelector(".back-to-send-btn")`, "Ayarlar sayfası açıldı");
      await clickSelector(cdp, ".back-to-send-btn", "Gönder'e dön butonu");
      await waitFor(cdp, `document.querySelector(".mobile-segmented-bar")`, "Gönder sayfasına dönüş");
    }),
  );

  results.push(await runFlow(cdp, "mobile-collection-series-save", () => checkCollection(cdp, port, true)));
  return results;
}

async function main() {
  const needDesktop = only === "all" || only === "desktop";
  const needMobile = only === "all" || only === "mobile";

  const results = await withBrowserSession({ rootDir: ROOT, needDesktop, needMobile }, async ({ cdp, desktopPort, mobilePort }) => {
    const out = [];
    if (needDesktop) out.push(...(await runDesktopFlows(cdp, desktopPort)));
    if (needMobile) out.push(...(await runMobileFlows(cdp, mobilePort)));
    return out;
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(JSON.stringify({ summary: { total: results.length, passed, failed }, results }, null, 2));
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
