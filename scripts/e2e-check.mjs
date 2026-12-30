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
  if (mobile) await clickSelector(cdp, ".mobile-media-add-btn");
  else await clickButtonText(cdp, "Yeni Kayıt Ekle");
  const form = mobile ? ".ack-task-form" : ".media-editor-modal";
  await fillControl(cdp, form + " input[required]", "Tarihsiz örnek");
  const toggleHistory = () => clickSelector(cdp, ".collection-history label.collection-history-toggle");
  await toggleHistory();
  await fillControl(cdp, ".collection-history-year", "2017");
  await toggleHistory();
  await waitFor(cdp, `document.querySelector("${form} select").value === "planned" &&
    !document.querySelector(".collection-history-year")`, "Geçmiş seçimi geri alındı");
  await toggleHistory();
  await waitFor(cdp, 'document.querySelector(".collection-history-year")?.value === ""', "Yıl isteğe bağlı");
  await clickSelector(cdp, form + ' button[type="submit"]');
  await waitFor(cdp, '!document.querySelector(".collection-history") && document.body.innerText.includes("Tarihsiz örnek")', "Yılı bilinmeyen eser kaydedildi");
  if (mobile) await clickSelector(cdp, ".mobile-media-add-btn");
  else await clickButtonText(cdp, "Yeni Kayıt Ekle");
  await fillControl(cdp, form + " input[required]", "Geçmiş film örneği");
  await clickSelector(cdp, ".collection-history-toggle input");
  await waitFor(cdp, `document.querySelector("${form} select").value === "completed" &&
    !document.querySelector('${form} input[type=date]')`, "Geçmişte Bitirildi seçildi");
  await fillControl(cdp, ".collection-history-year", "2018");
  const ratingField = form + ' input[max="10"]';
  await fillControl(cdp, ratingField, "6");
  await clickSelector(cdp, form + ' button[type="submit"]');
  await waitFor(cdp, '!document.querySelector(".collection-history")', "Geçmiş kayıt kaydedildi");
  const setChoice = async (selector, value) => {
    await cdp.evalJson(`
      const el = document.querySelector(${JSON.stringify(selector)});
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    `);
    await sleep(160);
  };
  await clickSelector(cdp, ".collection-stats summary");
  await clickSelector(cdp, ".collection-stats-controls button");
  await waitFor(cdp, 'document.querySelector(".collection-stats-info")?.innerText.includes("Tekrarlar")', "İstatistik açıklaması");
  await clickSelector(cdp, ".collection-stats-controls button");
  await setChoice(".collection-stats select", "2018");
  await waitFor(cdp, 'document.querySelector(".collection-stats-body strong")?.innerText.includes("1 bitirme")', "Geçmiş yıl sayacı");
  await waitFor(cdp, 'Array.from(document.querySelectorAll(".collection-stats-types b"), el => el.textContent).join() === "1,0,0,0" && !document.querySelector(".collection-stats-meta")', "Dönem dağılımı");
  await setChoice(".collection-stats select", "");
  await waitFor(cdp, 'document.querySelector(".collection-stats-meta")?.innerText.includes("Ortalama puan")', "Genel ortalama");
  await clickSelector(cdp, ".collection-stats summary");
  for (const period of ["history", "current", "all", "history"]) {
    await cdp.evalJson(`
      const el = document.querySelector('select[aria-label="Dönem filtresi"]');
      el.value = "${period}";
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    `);
    await waitFor(cdp, `Array.from(document.querySelectorAll(".media-list-row, .mobile-media-row-item"))
      .some(row => row.innerText.includes("Geçmiş film örneği") && row.innerText.includes("2018")) === ${period !== "current"}`, "Dönem filtresi " + period);
  }
  const filmRow = 'Array.from(document.querySelectorAll(".media-list-row, .mobile-media-row-item")).find(row => row.innerText.includes("Geçmiş film örneği"))';
  async function filmMenu(label) {
    await cdp.evalJson(filmRow + '.scrollIntoView({block:"center", behavior:"instant"});');
    await sleep(160);
    await cdp.evalJson(filmRow + '.querySelector(".media-more-btn, .mobile-media-more-btn").click();');
    await sleep(180);
    await clickButtonText(cdp, label, mobile ? ".mobile-media-sheet" : ".media-row-menu");
  }
  await filmMenu("Tekrar Başla");
  await waitFor(cdp, 'document.body.innerText.includes("Güncel listesine taşındı")', "Gizlenen kaydın bildirimi");
  await setChoice('select[aria-label="Dönem filtresi"]', "all");
  await waitFor(cdp, filmRow + '?.innerText.includes("2018") === false', "Yeni izleyiş başladı");
  if (mobile) await filmMenu("Bitir");
  else await cdp.evalJson(filmRow + '.querySelector(".is-finish").click();');
  await waitFor(cdp, 'document.querySelector(".collection-runs") && document.querySelector("input[type=date]")?.value && !document.querySelector(".collection-history-year")', "Güncel bitirme tarihi");
  await waitFor(cdp, "document.querySelector(" + JSON.stringify(ratingField) + ")?.value === '6'", "Önceki puan hazır");
  await fillControl(cdp, ratingField, "8");
  await clickSelector(cdp, form + ' button[type="submit"]');
  await waitFor(cdp, '!document.querySelector(".collection-runs")', "Yeni puan kaydedildi");
  await filmMenu("Düzenle");
  await clickSelector(cdp, ".collection-runs summary");
  await waitFor(cdp, `Array.from(document.querySelectorAll(".collection-runs li")).map(el => el.innerText).every((t,i) =>
    i === 0 ? t.includes("2018") && t.includes("6/10") : t.includes("8/10")) &&
    document.querySelectorAll(".collection-runs li").length === 2`, "İki izleyiş ve puanları korundu");
  await setChoice(form + " select", "in_progress");
  await waitFor(cdp, 'document.querySelectorAll(".collection-runs li").length === 3', "Durum menüsünden yeni tur");
  await clickSelector(cdp, form + ' button[type="submit"]');
  await waitFor(cdp, '!document.querySelector(".collection-runs")', "Yeni tur kaydedildi");
  await filmMenu("Düzenle");
  await setChoice(form + " select", "completed");
  await waitFor(cdp, "document.querySelector(" + JSON.stringify(ratingField) + ")?.value === '8'", "İkinci puan korundu");
  await fillControl(cdp, ratingField, "9");
  await clickSelector(cdp, form + ' button[type="submit"]');
  await waitFor(cdp, '!document.querySelector(".collection-runs")', "Üçüncü tur kaydedildi");
  await filmMenu("Düzenle");
  await waitFor(cdp, 'Array.from(document.querySelectorAll(".collection-runs li strong")).map(el => el.textContent).join(",") === "★ 6/10,★ 8/10,★ 9/10"', "Üç puan korundu");
  await clickButtonText(cdp, "Vazgeç", form);
  if (mobile) await clickSelector(cdp, ".mobile-media-add-btn");
  else await clickButtonText(cdp, "Yeni Kayıt Ekle");
  await fillControl(cdp, form + " input[required]", "Geçmiş film örneği");
  await waitFor(cdp, 'document.querySelector(".collection-existing input")?.validity.valueMissing', "Aynı adlı esere açık onay");
  await clickSelector(cdp, ".collection-existing button");
  await waitFor(cdp, 'document.querySelector(".collection-runs li")', "Benzer kayıttan mevcut geçmişe geçiş");
  await clickButtonText(cdp, "Vazgeç", form);
  const actions = mobile ? ".mobile-media-row-item.is-type-series .collection-quick" : ".media-list-row.is-type-series .media-list-actions";
  await clickButtonText(cdp, "+1 Bölüm", actions);
  await clickButtonText(cdp, "Bitir", actions);
  await waitFor(cdp, 'document.querySelector("form:has(.collection-summary) select")?.value === "completed"', "Diziyi bitirme");
  await clickButtonText(cdp, "Vazgeç", "form:has(.collection-summary)");
  const openSeries = async (prefix = "") => {
    if (mobile) await clickSelector(cdp, prefix + ".mobile-media-row-item.is-type-series");
    else {
      // The row menu closes on scroll. Finish scrolling before opening it.
      const selector = prefix + ".media-list-row.is-type-series .media-more-btn";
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
  await waitFor(cdp, 'Array.from(document.querySelectorAll(".mobile-series-card,.media-series-card")).some(el => el.innerText.includes("Dune"))', "Dune kartı");
  await cdp.evalJson(`
    const card = [...document.querySelectorAll(".mobile-series-card,.media-series-card")].find(el => el.textContent.includes("Dune"));
    card.setAttribute("data-test-dune", "true");
    card.scrollIntoView({block:"center", behavior:"instant"});
    return true;
  `);
  await waitFor(cdp, `(() => {
    const card = [...document.querySelectorAll(".mobile-series-card,.media-series-card")].find(el => el.textContent.includes("Dune") && el.innerText.includes("1/3"));
    if (!card) return false;
    document.querySelector("[data-test-dune]")?.removeAttribute("data-test-dune");
    card.setAttribute("data-test-dune", "true");
    return true;
  })()`, "Eksik film dahil seri sayısı");
  await clickSelector(cdp, "[data-test-dune]");
  await clickSelector(cdp, ".collection-open-series");
  await waitFor(cdp, 'document.querySelectorAll(".collection-movies button").length === 1', "Tek eksik film");
  await clickSelector(cdp, ".collection-movies button");
  await waitFor(cdp, 'document.querySelector(".collection-dialog [role=status]")?.innerText.includes("eklendi") && !document.querySelector(".collection-movies button")', "İzleme listesine kayıt");
  await waitFor(cdp, '!document.querySelector(".collection-archive")', "Listeye eklerken geçmiş işlemi gizli");
  await clickSelector(cdp, ".collection-dialog .collection-heading button");
  await clickSelector(cdp, ".series-more");
  await clickSelector(cdp, ".series-options:popover-open .series-history");
  await clickSelector(cdp, ".collection-archive button");
  await clickButtonText(cdp, "Onayla", ".collection-archive");
  await waitFor(cdp, 'document.querySelector(".collection-dialog [role=status]")?.innerText.includes("1 film geçmişe eklendi") && document.querySelector(".collection-dialog p")?.innerText.includes("2/3")', "Listeden geçmişe toplu kayıt");
  await clickSelector(cdp, ".collection-dialog .collection-heading button");
  await waitFor(cdp, '!document.querySelector(".collection-open-series")', "Tam seride ekleme gizli");
  await cdp.evalJson(`
    const card = [...document.querySelectorAll(".media-series-card,.mobile-series-card")].find(el => el.textContent.includes("Organize İşler"));
    card.parentElement.setAttribute("data-test-mixed", "true");
    card.click();
    return true;
  `);
  await waitFor(cdp, 'document.querySelector("[data-test-mixed]").innerText.includes("Karun Hazinesi") && !document.querySelector("[data-test-mixed]").innerText.includes("2026-2026")', "Seride Türkçe ad ve tek yıl");
  await openSeries("[data-test-mixed] ");
  await waitFor(cdp, 'document.querySelector("form:has(.collection-summary) input[required]")?.value === "Organize İşler: Karun Hazinesi"', "Düzenlemede Türkçe başlık");
  await clickButtonText(cdp, "Vazgeç", form);
}

async function scratchFlow(cdp) {
  const click = selector => clickSelector(cdp, ".scratch-panel " + selector);
  await waitFor(cdp, 'document.querySelector(".scratch-trigger")', "Yaz Dostum düğmesi");
  await cdp.evalJson('document.querySelector(".scratch-trigger").scrollIntoView({block:"center"}); return true;');
  await sleep(300);
  const top = await cdp.evalJson('return document.querySelector(".scratch-trigger").getBoundingClientRect().top');
  await clickSelector(cdp, ".scratch-trigger");
  await waitFor(cdp, 'document.querySelector(".scratch-panel[open]")', "Yaz Dostum paneli");
  const layout = await cdp.evalJson(`
    const trigger = document.querySelector(".scratch-trigger");
    const a = trigger.getBoundingClientRect(), b = trigger.nextElementSibling.getBoundingClientRect();
    const panel = document.querySelector(".scratch-panel");
    return Math.abs(a.top - ${top}) < 2 && b.left - a.right >= 4 && panel.scrollWidth <= panel.clientWidth + 1;
  `);
  if (!layout) throw Error("Yaz Dostum açılınca yerleşim değişti veya düğmeler sıkıştı.");
  const initial = await cdp.evalJson('return document.querySelectorAll(".scratch-message").length');
  for (let i = 0; i < initial; i++) {
    await click('[aria-label="Mesaj seçenekleri"]');
    await click('[aria-label="Kaydı sil"]');
    await waitFor(cdp, `document.querySelectorAll(".scratch-message").length === ${initial - i - 1}`, "Örnek mesaj silindi");
  }
  await waitFor(cdp, '!document.querySelector(".scratch-dot")', "Boş Yaz Dostum");
  await fillControl(cdp, ".scratch-panel input", "Kargo");
  await click("button[type=submit]");
  await click(".scratch-text");
  await fillControl(cdp, ".scratch-panel input", "Kargoyu al");
  await click("button[type=submit]");
  await waitFor(cdp, 'document.querySelector(".scratch-text")?.textContent === "Kargoyu al"', "Yaz Dostum düzenleme");
  await click('[aria-label="Mesaj seçenekleri"]');
  await click('[aria-label="Kaydı sil"]');
  await waitFor(cdp, '!document.querySelector(".scratch-dot")', "Yaz Dostum silme");
  await click(".scratch-feedback button");
  await click('[aria-label="Yaz Dostum panelini kapat"]');
  await waitFor(cdp, 'document.querySelector(".scratch-dot")', "Yaz Dostum göstergesi");
  const visible = await cdp.evalJson(`
    const dot = document.querySelector(".scratch-dot");
    const box = dot.getBoundingClientRect(), button = dot.parentElement.getBoundingClientRect();
    const accent = getComputedStyle(dot).getPropertyValue("--app-accent-rgb").split(",").map(Number);
    const color = getComputedStyle(dot).backgroundColor;
    return dot.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      box.width >= 8 && box.height >= 8 && box.right <= button.right && box.top >= button.top &&
      color === "rgb(" + accent.join(", ") + ")" && dot.parentElement.title === "Yaz Dostum";
  `);
  if (!visible) throw Error("Yaz Dostum göstergesi tema vurgu renginde görünmüyor.");
  await clickSelector(cdp, ".scratch-trigger");
  await waitFor(cdp, 'document.querySelector(".scratch-text")?.textContent === "Kargoyu al"', "Yaz Dostum geri alma");
  await click('[aria-label="Büyüt"]');
  await cdp.evalJson(`
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(",")[1]), c => c.charCodeAt(0));
    data.items.add(new File([bytes], "deneme.png", {type:"image/png"}));
    const panel = document.querySelector(".scratch-panel");
    if (panel.classList.contains("scratch-sheet")) {
      panel.querySelector('[aria-label="Fotoğraf ekle"]').click();
      const file = panel.querySelector('input[type=file]');
      file.files = data.files;
      file.dispatchEvent(new Event("change", {bubbles:true}));
    } else panel.dispatchEvent(new ClipboardEvent("paste", {clipboardData:data, bubbles:true}));
    return true;
  `);
  await waitFor(cdp, 'document.querySelector(".scratch-preview img")', "Fotoğraf önizleme");
  await fillControl(cdp, ".scratch-compose input", "Ders notu");
  await click("button[type=submit]");
  await waitFor(cdp, 'document.querySelector(".mine .scratch-photo img")?.naturalWidth === 16 && document.querySelector(".scratch-message:last-child .scratch-text")?.textContent === "Ders notu"', "Fotoğraflı mesaj");
  await click(".scratch-photo");
  await waitFor(cdp, 'document.querySelector(".scratch-viewer[open] a[download]")', "Fotoğraf indirme");
  await clickSelector(cdp, ".scratch-viewer button");
  await click('[aria-label="Küçült"]');
  await click('[aria-label="Yaz Dostum panelini kapat"]');
}

async function checkFocusSave(cdp, port, mobile, expanded = false, zoom = 100) {
  if (mobile || (!expanded && zoom === 125)) {
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/?preview=1&page=focus` });
    if (!mobile) await clickSelector(cdp, 'button[aria-label="Ana Sayfa"]');
  }
  const root = mobile ? ".mobile-pomodoro-card" : expanded ? ".pomodoro-focus:modal" : "section.dashboard-pomodoro";
  const controls = root + (mobile ? " .mobile-pomodoro-controls" : " .pomodoro-controls");
  if (expanded) await clickSelector(cdp, ".pomodoro-expand");
  await waitFor(cdp, `document.querySelector("${controls}")`, "Pomodoro");
  if (!mobile) await cdp.evalJson(`
    document.documentElement.style.setProperty("--ui-scale", "${zoom / 100}");
    document.documentElement.dataset.uiScale = "${zoom}";
    return true;
  `);
  await cdp.send("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
  await sleep(450);
  const measure = () => cdp.evalJson(`
    const row = document.querySelector("${controls}");
    const reset = row.lastElementChild;
    const stats = document.querySelector("${root} ${mobile ? ".mobile-card-meta-pill" : ".pomodoro-stat-val"}");
    return {
      position: [reset.offsetLeft, reset.offsetWidth, row.offsetHeight, reset.offsetTop],
      minutes: Number(stats.textContent.match(/(\\d+) dk/)?.[1] || 0),
      fits: [...row.children].every(b => b.scrollWidth <= b.clientWidth + 1)
    };
  `);
  const before = await measure();
  await clickSelector(cdp, controls + " button:first-child");
  await sleep(220);
  const running = await measure();
  await cdp.evalJson(`
    const now = Date.now;
    try {
      Date.now = () => now() + 61000;
      document.querySelector("${controls} button:first-child").click();
    } finally { Date.now = now; }
    return true;
  `);
  await waitFor(cdp, `document.querySelector("${controls} .pomodoro-save")`, "Kaydet");
  await sleep(220);
  const paused = await measure();
  await clickSelector(cdp, controls + " .pomodoro-save");
  await sleep(300);
  const saved = await measure();
  if (expanded) await clickSelector(cdp, ".pomodoro-focus:modal .pomodoro-close");
  if (saved.minutes !== before.minutes + 1 || [running, paused, saved].some(
    m => !m.fits || m.position.some((n, i) => Math.abs(n - before.position[i]) > 1)
  )) throw new Error(JSON.stringify({ before, running, paused, saved }));
}

async function runDesktopFlows(cdp, port) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 2048,
    height: 1152,
    deviceScaleFactor: 1.25,
    mobile: false,
  });
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  await waitFor(cdp, `document.querySelector('button[aria-label="Ana Sayfa"]')`, "desktop navigation");
  await sleep(300);

  const results = [await runFlow(cdp, "desktop-scratch", () => scratchFlow(cdp))];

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
    await runFlow(cdp, "desktop-calendar-view", async () => {
      await clickSelector(cdp, '.weekly-header-pill:not(.is-today-return)', "Aylık plan");
      await waitFor(cdp, 'Boolean(document.querySelector(".plan-calendar"))', "Aylık plan takvimi");
      const hasRemoved = await cdp.evalJson('return Boolean(document.querySelector(".calendar-exam-btn, .calendar-programs-btn, .month-day-add-btn"));');
      if (hasRemoved) throw new Error("Aylık planda kaldırılmış butonlar hâlâ görünüyor.");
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
      for (const label of ["Ana Sayfa", "ACK AI", "Koleksiyon", "Abonelikler", "Ayarlar", "Ana Sayfa"]) {
        if (label === "ACK AI") {
          // Stand in for Tauri only at the Gemini boundary. The real reader must find
          // the film saved by the previous flow and return its navigation reference.
          await cdp.evalJson(`
            window.__TAURI_INTERNALS__ = {
              async invoke(command, args) {
                if (command === "gemini_key_status") return true;
                if (command !== "gemini_chat") throw Error("Beklenmeyen komut");
                if (!args.toolTurns) {
                  const call = { id: "film-1", name: "query_collection", args: { query: "E2E Film" } };
                  return { text: "", tool_calls: [call], model_content: {
                    role: "model", parts: [{ functionCall: call, thoughtSignature: "test-imza" }]
                  }};
                }
                const [model, result] = args.toolTurns;
                const reply = result.parts[0].functionResponse;
                const film = reply.response.items.find(item => item.title === "E2E Film");
                if (!film || reply.id !== "film-1" || model.parts[0].thoughtSignature !== "test-imza") {
                  throw Error("Koleksiyon araç yanıtı hatalı");
                }
                return { text: film.title + " koleksiyonunda kayıtlı." };
              }
            };
            return true;
          `);
        }
        await clickSelector(cdp, `button[aria-label=${JSON.stringify(label)}]`, `sekme: ${label}`);
        await sleep(220);
        if (label === "ACK AI") {
          await fillControl(cdp, "#ai-prompt", "Koleksiyonumda E2E Film var mı?");
          await clickSelector(cdp, ".ai-capsule-send-btn", "Koleksiyon sorgusu");
          await waitFor(cdp, 'document.querySelector(".ai-record-links")?.innerText.includes("E2E Film")', "ACK AI yeni filmi buldu");
          await cdp.evalJson("delete window.__TAURI_INTERNALS__; return true;");
          await clickButtonText(cdp, "E2E Film", ".ai-record-links");
          await waitFor(cdp, 'document.querySelector(".media-editor-modal input[required]")?.value==="E2E Film"', "Sohbetten doğru film açıldı");
          await clickButtonText(cdp,"Vazgeç",".media-editor-modal");
        }
      }
      await clickSelector(cdp, 'button[aria-label="Ayarlar"]', "Ayarlar sekmesi");
      await clickButtonText(cdp, "Açık");
      await waitFor(cdp, `document.documentElement.dataset.theme === "light"`, "açık tema geçişi");
      await clickButtonText(cdp, "Koyu");
      await waitFor(cdp, `document.documentElement.dataset.theme === "dark"`, "koyu tema geçişi");
    }),
  );

  results.push(await runFlow(cdp, "desktop-collection-series-save", () => checkCollection(cdp, port, false)));
  for (const [width, height, scale, zoom] of [[2560, 1440, 1, 125], [1707, 1067, 1.5, 110]]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
    for (const expanded of [false, true]) {
      results.push(await runFlow(cdp, `desktop-focus-${width}-${expanded ? "expanded" : "normal"}`,
        () => checkFocusSave(cdp, port, false, expanded, zoom)));
    }
  }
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

  const results = [await runFlow(cdp, "mobile-refresh-animation", async () => {
    await clickSelector(cdp, ".refresh-button");
    const angle = () => cdp.evalJson(`return getComputedStyle(document.querySelector(".refresh-button svg")).transform;`);
    await sleep(100);
    const first = await angle();
    await sleep(150);
    if (first === await angle()) throw new Error("Eşitleme simgesi dönmedi");
    await waitFor(cdp, 'document.querySelector(".refresh-button:enabled:not(.is-busy)")', "Eşitleme düğmesi hazır");
  })];
  results.push(await runFlow(cdp, "mobile-scratch", () => scratchFlow(cdp)));

  results.push(
    await runFlow(cdp, "mobile-nav-tabs", async () => {
      for (const tab of ["Rutin", "Arşiv", "Evren", "Plan"]) {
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
          for (const subTab of ["Abonelikler", "Notlar"]) {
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
    await runFlow(cdp, "mobile-calendar-view", async () => {
      await clickSelector(cdp, 'button[title="Tüm Haftalık Plan"]', "Aylık plan");
      await waitFor(cdp, 'Boolean(document.querySelector(".plan-calendar"))', "Mobil aylık plan takvimi");
      const hasRemoved = await cdp.evalJson('return Boolean(document.querySelector(".calendar-exam-btn, .calendar-programs-btn, .month-day-add-btn"));');
      if (hasRemoved) throw new Error("Mobil aylık planda kaldırılmış butonlar hâlâ görünüyor.");
      await clickSelector(cdp, ".mobile-plan-back-btn", "Plana dön");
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
      await clickButtonText(cdp, "Evren", ".mobile-nav");
      await waitFor(cdp, 'document.querySelector(".mobile-segmented-bar .is-active")?.textContent.trim() === "Koleksiyon" && !document.querySelector(".send-card")', "Evren açılışı");
      await clickButtonText(cdp, "ACK AI", ".mobile-segmented-bar");
      await waitFor(cdp, 'document.querySelector(".mobile-ai-messages")', "Sohbet açılışı");
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 44, bottom: 34 } });
      try {
        const valid = await cdp.evalJson(`
          const list = document.querySelector(".mobile-ai-messages");
          const page = document.scrollingElement;
          const composer = document.querySelector(".mobile-ai-composer");
          const top = composer.getBoundingClientRect().top;
          if (page.scrollHeight > innerHeight || list.scrollHeight > list.clientHeight) return false;
          const copies = Array.from({length: 12}, () => list.firstElementChild.cloneNode(true));
          list.append(...copies);
          list.scrollTop = 120;
          const ok = list.scrollTop > 0 && page.scrollHeight === innerHeight &&
            composer.getBoundingClientRect().top === top;
          copies.forEach(node => node.remove());
          return ok;
        `);
        if (!valid) throw Error("ACK AI sohbet kaydırma alanı beklenen sınırlar dışında.");
      } finally {
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: {} });
      }
      await clickButtonText(cdp, "Severance", ".chat-record-links");
      await waitFor(cdp, 'Array.from(document.querySelectorAll("input")).some(i=>i.value==="Severance")', "Mobil sohbetten doğru dizi açıldı");
      await clickButtonText(cdp,"Vazgeç","form:has(.collection-summary)");
      await clickButtonText(cdp, "Evren", ".mobile-nav");
      await clickSelector(cdp, 'button[aria-label="Ayarlar"], button[title="Ayarlar"]', "Mobil Ayarlar butonu");
      await waitFor(cdp, `document.querySelector(".back-to-send-btn")`, "Ayarlar sayfası açıldı");
      await clickSelector(cdp, ".back-to-send-btn", "Evren’a dön butonu");
      await waitFor(cdp, `document.querySelector(".mobile-segmented-bar")`, "Evren sayfasına dönüş");
    }),
  );

  results.push(await runFlow(cdp, "mobile-collection-series-save", () => checkCollection(cdp, port, true)));
  results.push(await runFlow(cdp, "mobile-focus-save", () => checkFocusSave(cdp, port, true)));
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
