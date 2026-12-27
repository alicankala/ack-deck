import { nativeNavigation } from "./nativeNavigation";
import { onAppEvent } from "./events";
import { TitleBar } from "./components/TitleBar";
import { FooterTicker } from "./components/FooterTicker";
import { UpdateNotice } from "./components/UpdateNotice";
import { storageWarning } from "./unlimitedStorage";
import { Subscriptions } from "./components/Subscriptions";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useDesktop } from "./useDesktop";
import { getDesktopStatus } from "./desktopClient";
import { usePhoneCompanion } from "./usePhoneCompanion";
import { useDormMealReminder } from "./useDormMealReminder";
import { useMatchReminder } from "./useMatchReminder";
import { PhoneCommands } from "./components/PhoneCommands";
import { useReminders } from "./useReminders";
import { useNavigationHistory } from "./useNavigationHistory";
import { Dashboard } from "./components/Dashboard";
import type { AiPromptHandoff } from "./aiPromptHandoff";
import { DesktopToastStack } from "./components/DesktopToastStack";
const loadConversationHistory = () => import("./components/ConversationHistory").then(module => ({ default: module.ConversationHistory }));
const ConversationHistory = lazy(loadConversationHistory);
import { useConversations } from "./useConversations";
const loadAckAi = () => import("./components/AckAi").then(module => ({ default: module.AckAi }));
const AckAi = lazy(loadAckAi);
import { AiQuotaMeter } from "./components/AiQuotaMeter";
import { Icon } from "./components/Icon";
const loadProjects = () => import("./components/Projects").then(module => ({ default: module.Projects }));
const Projects = lazy(loadProjects);
const loadWeeklyPlan = () => import("./components/WeeklyPlan").then(module => ({ default: module.WeeklyPlan }));
const WeeklyPlan = lazy(loadWeeklyPlan);
const loadPhoneInbox = () => import("./components/PhoneInbox").then(module => ({ default: module.PhoneInbox }));
const PhoneInbox = lazy(loadPhoneInbox);
import { Sidebar, type Page } from "./components/Sidebar";
import { normalizeRoute, type NavigationTarget, type NormalizedNavigationTarget } from "./navigation";
const loadSettings = () => import("./components/Settings").then(module => ({ default: module.Settings }));
const Settings = lazy(loadSettings);
const loadNotes = () => import("./components/Notes").then(module => ({ default: module.Notes }));
const Notes = lazy(loadNotes);
const loadMediaTracker = () => import("./components/MediaTracker").then(module => ({ default: module.MediaTracker }));
const MediaTracker = lazy(loadMediaTracker);
import { useAutoBackup } from "./useAutoBackup";
import { loadPreferences } from "./preferences";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { loadInboxIndex, type InboxReference } from "./productIntelligence";

import { loadProjectSnapshot, saveProjects, type Project } from "./projectStore";
import "./App.css";
import "./styles/app-desktop-scale.css";
import "./content-polish.css";
import "./desktop-layout.css";
import "./styles/dashboard-schedule.css";
import "./styles/dashboard-tasks.css";
import "./styles/pomodoro.css";
import "./styles/titlebar-converter.css";
import "./styles/widgets-cards.css";
import "./styles/media-overview.css";
import "./styles/media-tracker.css";
import "./styles/media-modals.css";
import "./styles/media-ai-modal.css";
import "./styles/media-seasons.css";
import "./styles/update-settings.css";
import "./components/ackAi.css";
import "./components/ackAi-messages.css";
import "./styles/light-theme.css";
import "./styles/light-theme-components.css";

const LAST_PAGE_KEY = "ack-deck.last-active-page.v1";

function getSavedInitialTarget(): NormalizedNavigationTarget {
  try {
    const raw = sessionStorage.getItem(LAST_PAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.page === "string") {
        return normalizeRoute(parsed as NavigationTarget);
      }
    }
  } catch {}
  const pref = loadPreferences();
  return normalizeRoute({ page: (pref.startPage as Page) || "home" });
}

function App() {
  const [preferences, setPreferences] = useState(loadPreferences);
  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme ?? "dark";
  }, [preferences.theme]);
  const { route, navigate } = useNavigationHistory(getSavedInitialTarget(), () => restoring || aiBusy || history.mutating);
  const page = route.target.page;
  const setPage = (nextPage: Page) => navigate({ page: nextPage });

  useEffect(() => {
    try {
      if (route.target && route.target.page) {
        sessionStorage.setItem(
          LAST_PAGE_KEY,
          JSON.stringify({
            page: route.target.page,
            id: route.target.id,
            ...(route.target.tool ? { tool: route.target.tool } : {}),
          }),
        );
      }
    } catch {}
  }, [route.target]);
  useEffect(() => onAppEvent("ack-navigate", (detail) => {
    if (detail && typeof (detail as { page?: unknown }).page === "string") {
      navigate(normalizeRoute(detail as NavigationTarget));
    }
  }), [navigate]);
  useAutoBackup();

  useEffect(() => {
    if (isTauri()) {
      invoke("clear_notifications").catch(() => {});
      const onFocus = () => {
        invoke("clear_notifications").catch(() => {});
      };
      window.addEventListener("focus", onFocus);
      return () => window.removeEventListener("focus", onFocus);
    }
  }, []);
  const [restoring, setRestoring] = useState(false);
  const [restoreBlocked, setRestoreBlocked] = useState(false);
  useEffect(() => onAppEvent("ack-restore-blocked", () => { setRestoreBlocked(true); setRestoring(true); }), []);
  useEffect(() => onAppEvent("ack-restore-active", (active) => { setRestoring(active === true); }), []);
  const navigateNative = useCallback((target: string) => {
    const next = nativeNavigation(target); if (next) navigate(next);
  }, [navigate]);
  const desktop = useDesktop(navigateNative);
  const history = useConversations();

  useEffect(() => {
    if (route.target.page === "ai" && route.target.id) {
      history.select(route.target.id);
    }
  }, [route.target.page, route.target.id, history.select]);

  const [aiBusy, setAiBusy] = useState(false);
  const [aiHistoryOpen, setAiHistoryOpen] = useState(true);
  const [phoneAiDraft, setPhoneAiDraft] = useState<{id:string;text:string;attachment?:import("./aiAttachments").AiAttachment}>();
  const [aiPrompt, setAiPrompt] = useState<AiPromptHandoff>();
  const consumeAiPrompt = useCallback((id: string) => setAiPrompt(current => current?.id === id ? undefined : current), []);
  const askAi = (text: string) => { setAiPrompt({ id: crypto.randomUUID(), text }); navigate({ page: "ai" }); };
  useEffect(() => onAppEvent("ack-ai-question", (text) => { if (typeof text === "string" && text.length <= 200) { setAiPrompt({ id: crypto.randomUUID(), text }); navigate({ page: "ai" }); } }), [navigate]);
  const [projectStorage, setProjectStorage] = useState(loadProjectSnapshot);
  const [projects, setProjects] = useState<Project[]>(projectStorage.entries);
  const [notice, setNotice] = useState(projectStorage.warning ?? "");
  const [storageError, setStorageError] = useState(storageWarning);
  useEffect(() => {
    const update = () => setStorageError(storageWarning());
    const offStorage = onAppEvent("ack-storage-status", update);
    const offBackupFail = onAppEvent("ack-auto-backup-failed", (detail) => {
      const msg = detail?.message;
      setNotice(msg ? `Otomatik yedekleme başarısız: ${msg}` : "Otomatik yedekleme tamamlanamadı.");
    });
    update();
    return () => {
      offStorage();
      offBackupFail();
    };
  }, []);
  useEffect(() => onAppEvent("ack-data-changed", () => { const value = loadProjectSnapshot(); setProjectStorage(value); setProjects(value.entries); }), []);
  useReminders(setNotice);
  useDormMealReminder(setNotice);
  useMatchReminder(setNotice);
  usePhoneCompanion(restoring, setNotice, desktop.visible);
  useEffect(() => onAppEvent("ack-data-restored", (outcome) => { const value = loadProjectSnapshot(); setProjectStorage(value); setProjects(value.entries); setPreferences(loadPreferences()); setAiPrompt(undefined); navigate({ page: "settings" }); void getDesktopStatus().then(desktop.setStatus).catch(() => {}); setNotice(outcome === "rollback" ? "Geri yükleme tamamlanamadı; önceki kayıtlar geri getirildi." : "Yedek başarıyla geri yüklendi."); }), [navigate, desktop.setStatus]);
  function changeProjects(next: Project[]) {
    if (!saveProjects(next, loadProjectSnapshot())) { setNotice("Projeler kaydedilemedi. Mevcut veriler korunuyor."); return false; }
    setProjects(next); return true;
  }
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function showDesktopNotification(title: string, body: string, target?: string) {
    if (isTauri()) {
      invoke("notify_desktop", { title, body, target: target ?? null }).catch(() => {
        try {
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            const notif = new Notification(title, { body });
            notif.onclick = () => {
              void invoke("show_main_window", { target: target ?? null }).catch(() => {});
              window.focus();
              if (target) navigateNative(target);
            };
          }
        } catch {}
      });
      return;
    }
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        const notif = new Notification(title, { body });
        notif.onclick = () => {
          window.focus();
          if (target) navigateNative(target);
        };
      }
    } catch {}
  }

  const desktopInitialized = useRef(false);
  if (desktop.visible) desktopInitialized.current = true;

  const notifiedPhoneItems = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    const checkIncomingItems = (overrideList?: InboxReference[]) => {
      const inboxList = overrideList || loadInboxIndex();
      if (!inboxList) return;

      const unhandled = inboxList.filter(item => !item.handled && !notifiedPhoneItems.current.has(item.id));
      for (const item of unhandled) {
        notifiedPhoneItems.current.add(item.id);
        const kindLabels: Record<string, string> = {
          text: "Metin Notu",
          link: "Bağlantı",
          audio: "Sesli Not",
          image: "Fotoğraf",
          file: "Dosya",
        };
        const label = kindLabels[item.kind] || "İçerik";
        const itemTitle = item.title || "Yeni öğe";
        showDesktopNotification("Telefondan Yeni Öğe", `${label}: "${itemTitle}"`, `inbox:${item.id}`);
        setNotice(`📲 Telefondan yeni ${label.toLowerCase()} geldi: "${itemTitle}"`);
      }
    };

    const onChanged = () => checkIncomingItems();
    const offData = onAppEvent("ack-data-changed", onChanged);
    const offInbox = onAppEvent("ack-inbox-updated", onChanged);

    return () => {
      offData();
      offInbox();
    };
  }, []);

  const projectsView = (
    <Projects
      projects={projects}
      onChange={changeProjects}
      fullPage
      initialId={route.target.id}
      initialTool={route.target.tool ?? "speed"}
      onNavigate={navigate}
      onAskAi={askAi}
    />
  );

  const isDashboardView = page === "home" || page === "tasks";
  const dashboardView = (
    <Dashboard
      targetId={page === "home" ? route.target.id : undefined}
      taskInitialId={page === "tasks" ? route.target.id : undefined}
      taskFocusNew={page === "tasks" && route.target.intent === "new-task"}
      taskInitialDate={page === "tasks" ? route.target.date : undefined}
      projects={projects}
      refreshMs={preferences.pcRefreshMs}
      onNavigate={navigate}
    />
  );

  const pageViews: Record<Page, ReactNode> = {
    home: dashboardView,
    ai: (
      <div className="ai-workspace-page ai-minimal-workspace">
        <header className="ai-minimal-topbar">
          <div className="ai-minimal-topbar-left">
            <button
              type="button"
              className="ai-topbar-back-btn"
              onClick={() => navigate({ page: "home" })}
            >
              <Icon name="back" size={14} />
              <span>Ana Sayfa</span>
            </button>
            <button
              type="button"
              className="ai-topbar-icon-btn"
              onClick={() => setAiHistoryOpen((v) => !v)}
              aria-label={aiHistoryOpen ? "Sohbet geçmişini gizle" : "Sohbet geçmişini göster"}
              aria-expanded={aiHistoryOpen}
              title={aiHistoryOpen ? "Geçmişi gizle" : "Geçmişi göster"}
            >
              ☰
            </button>
          </div>
          <div className="ai-minimal-topbar-right">
            <AiQuotaMeter />
          </div>
        </header>
        <div className={`ai-history-layout ai-minimal-layout ${aiHistoryOpen ? "" : "is-history-collapsed"}`}>
          {aiHistoryOpen && (
            <ConversationHistory
              history={{
                ...history,
                newChat: () => { setAiPrompt(undefined); history.newChat(); },
                select: (id) => { setAiPrompt(undefined); history.select(id); },
              }}
              disabled={aiBusy}
            />
          )}
          {history.ready ? (
            <AckAi
              hidePageHeading
              prefill={phoneAiDraft}
              onPrefillConsumed={() => setPhoneAiDraft(undefined)}
              key={history.activeId || "unsaved"}
              blocked={history.mutating}
              onNewChat={() => { setAiPrompt(undefined); history.newChat(); }}
              onBusyChange={setAiBusy}
              messages={history.messages}
              initialPrompt={aiPrompt}
              onPromptConsumed={consumeAiPrompt}
              onMessagesChange={history.setMessages}
              onOpenSettings={() => setPage("settings")}
              onNavigate={navigate}
            />
          ) : (
            <div className="ai-page">
              <div className="ai-messages">
                <p role="status">{history.error || "Sohbetler yükleniyor..."}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    ),
    settings: <Settings preferences={preferences} onPreferencesChange={setPreferences} desktop={desktop.status} onDesktopChange={desktop.setStatus} />,
    inbox: <PhoneInbox initialId={route.target.id} onAiDraft={(text,attachment) => { setAiPrompt(undefined); setPhoneAiDraft({id:crypto.randomUUID(),text,attachment}); navigate({page:"ai"}); }} />,
    subscriptions: <Subscriptions initialId={page === "subscriptions" ? route.target.id : undefined} />,
    calendar: <WeeklyPlan onNavigate={navigate} onAskAi={askAi} />,
    tasks: dashboardView,
    projects: projectsView,
    notes: <Notes initialId={page === "notes" ? route.target.id : undefined} createNew={page === "notes" && route.target.intent === "new-note"} />,
    media: <MediaTracker initialId={page==="media" ? route.target.id : undefined} />,
  };

  const pageFallback = (
    <div className="page-skeleton" role="status" aria-label="Sayfa yükleniyor">
      <div /><div /><div />
      <span className="sr-only">Sayfa yükleniyor</span>
    </div>
  );

  return (
    <>
      <div className="desktop-window-container">
        <div className={`app-shell${page === "ai" ? " is-ai-page" : ""}`} inert={restoring}>
          <Sidebar activePage={page} onNavigate={setPage} />
          <div className="main-column">
            <TitleBar onNotice={setNotice} />
            <main className={"main-content " + (isDashboardView ? "dashboard-main" : page === "ai" ? "ai-main" : "")}>
              {(desktopInitialized.current || desktop.visible) && (
                <div key={`${page}-${route.serial}`}>
                  <Suspense fallback={pageFallback}>
                    {pageViews[page] ?? pageViews.home}
                  </Suspense>
                </div>
              )}
            </main>
            {desktop.visible && !restoring && <FooterTicker />}
          </div>
          <PhoneCommands paused={restoring} onNotice={setNotice} />
          <UpdateNotice blocked={restoring || aiBusy} hidden={page === "settings"} />
          <DesktopToastStack notice={notice} error={storageError} onDismissNotice={() => setNotice("")} />
        </div>
      </div>
      {restoring && <div className="restore-overlay" role={restoreBlocked ? "alert" : "status"}>{restoreBlocked ? "Geri yükleme kurtarılamadı. Kurtarma kaydı korunuyor. ACKDeck'i kapatıp yeniden açın; kurtarma tamamlanana kadar değişiklik yapamazsınız." : "Veriler güvenli biçimde geri yükleniyor. Lütfen bekleyin."}</div>}
    </>
  );
}

export default App;
