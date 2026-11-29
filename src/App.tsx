import { nativeNavigation } from "./nativeNavigation";
import { TitleBar } from "./components/TitleBar";
import { FooterTicker } from "./components/FooterTicker";
import { UpdateNotice } from "./components/UpdateNotice";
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
import { UndoToast } from "./components/UndoToast";
const loadConversationHistory = () => import("./components/ConversationHistory").then(module => ({ default: module.ConversationHistory }));
const ConversationHistory = lazy(loadConversationHistory);
import { useConversations } from "./useConversations";
const loadAckAi = () => import("./components/AckAi").then(module => ({ default: module.AckAi }));
const AckAi = lazy(loadAckAi);
import { Icon } from "./components/Icon";
import { AiQuotaMeter } from "./components/AiQuotaMeter";
const loadProjects = () => import("./components/Projects").then(module => ({ default: module.Projects }));
const Projects = lazy(loadProjects);
const loadWeeklyPlan = () => import("./components/WeeklyPlan").then(module => ({ default: module.WeeklyPlan }));
const WeeklyPlan = lazy(loadWeeklyPlan);
const loadTasks = () => import("./components/Tasks").then(module => ({ default: module.Tasks }));
const Tasks = lazy(loadTasks);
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

const PAGE_PRELOADERS = [
  loadTasks,
  loadNotes,
  loadWeeklyPlan,
  loadMediaTracker,
  loadAckAi,
  loadConversationHistory,
  loadPhoneInbox,
  loadProjects,
  loadSettings,
];
import { useAutoBackup } from "./useAutoBackup";
import { loadPreferences } from "./preferences";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { collectAckContext } from "./ackIntegration";
import { sendGeminiMessage, getGeminiKeyStatus, type AiMessage } from "./geminiClient";
import { redactSecrets } from "./privacy";
import { saveConversation, type Conversation } from "./conversationStore";
import { phoneRequest } from "./phoneClient";
import { executeRelayQuery, type RelayPendingQuery } from "./mobileRelay";
import { recordActivity } from "./activityStore";
import { saveInboxIndex, loadInboxIndex, type InboxReference } from "./productIntelligence";

import { loadProjectSnapshot, saveProjects, type Project } from "./projectStore";
import "./App.css";
import "./styles/app-desktop-scale.css";
import "./content-polish.css";
import "./desktop-layout.css";
import "./styles/light-theme.css";
import "./styles/light-theme-components.css";
import "./styles/dashboard-schedule.css";
import "./styles/dashboard-tasks.css";
import "./styles/pomodoro.css";
import "./styles/titlebar-converter.css";
import "./styles/widgets-cards.css";
import "./styles/media-overview.css";
import "./styles/media-tracker.css";
import "./styles/media-showcase.css";
import "./styles/media-modals.css";
import "./styles/media-seasons.css";
import "./styles/update-settings.css";
import "./components/ackAi.css";
import "./components/ackAi-messages.css";
import "./styles/ackAi-minimal.css";

const LAST_PAGE_KEY = "ack-deck.last-active-page.v1";
const KEEP_ALIVE_PAGES: readonly Page[] = ["home", "tasks", "calendar", "notes", "media", "subscriptions", "ai"];
const KEEP_ALIVE_SET = new Set<Page>(KEEP_ALIVE_PAGES);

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
  const [visitedPages, setVisitedPages] = useState<Page[]>(() => (KEEP_ALIVE_SET.has(page) ? [page] : []));
  const [tabSerials, setTabSerials] = useState<Partial<Record<Page, number>>>({});

  useEffect(() => {
    if (KEEP_ALIVE_SET.has(page)) {
      setVisitedPages(prev => (prev.includes(page) ? prev : [...prev, page]));
      if (route.target.id || route.target.intent || route.target.date) {
        setTabSerials(prev => (prev[page] === route.serial ? prev : { ...prev, [page]: route.serial }));
      }
    }
  }, [page, route.serial, route.target.id, route.target.intent, route.target.date]);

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
  useEffect(() => {
    const handleNavigate = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail && typeof detail.page === "string") {
        navigate(normalizeRoute(detail as NavigationTarget));
      }
    };
    window.addEventListener("ack-navigate", handleNavigate);
    return () => window.removeEventListener("ack-navigate", handleNavigate);
  }, [navigate]);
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
  useEffect(() => { const blocked = () => { setRestoreBlocked(true); setRestoring(true); }; window.addEventListener("ack-restore-blocked", blocked); return () => window.removeEventListener("ack-restore-blocked", blocked); }, []);
  useEffect(() => { const active = (event: Event) => { setRestoring((event as CustomEvent).detail === true); }; window.addEventListener("ack-restore-active", active); return () => window.removeEventListener("ack-restore-active", active); }, []);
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
  useEffect(() => { const question = (event: Event) => { const text = (event as CustomEvent).detail; if (typeof text === "string" && text.length <= 200) { setAiPrompt({ id: crypto.randomUUID(), text }); navigate({ page: "ai" }); } }; window.addEventListener("ack-ai-question", question); return () => window.removeEventListener("ack-ai-question", question); }, [navigate]);
  const [projectStorage, setProjectStorage] = useState(loadProjectSnapshot);
  const [projects, setProjects] = useState<Project[]>(projectStorage.entries);
  const [notice, setNotice] = useState(projectStorage.warning ?? "");
  useEffect(() => { const refresh = () => { const value = loadProjectSnapshot(); setProjectStorage(value); setProjects(value.entries); }; window.addEventListener("ack-data-changed", refresh); return () => window.removeEventListener("ack-data-changed", refresh); }, []);
  useReminders(setNotice);
  useDormMealReminder(setNotice);
  useMatchReminder(setNotice);
  usePhoneCompanion(restoring, setNotice, desktop.visible);
  useEffect(() => { const restored = (event: Event) => { const value = loadProjectSnapshot(); setProjectStorage(value); setProjects(value.entries); setPreferences(loadPreferences()); setAiPrompt(undefined); setVisitedPages([]); setTabSerials({}); navigate({ page: "settings" }); void getDesktopStatus().then(desktop.setStatus).catch(() => {}); setNotice((event as CustomEvent).detail === "rollback" ? "Geri yükleme tamamlanamadı; önceki kayıtlar geri getirildi." : "Yedek başarıyla geri yüklendi."); }; window.addEventListener("ack-data-restored", restored); return () => window.removeEventListener("ack-data-restored", restored); }, [navigate, desktop.setStatus]);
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

  const processingAiIds = useRef<Set<string>>(new Set());
  const notifiedPhoneItems = useRef<Set<string>>(new Set());

  const processMobileAiPrompt = async (item: InboxReference) => {
    if (processingAiIds.current.has(item.id)) return;
    processingAiIds.current.add(item.id);

    try {
      const hasKey = await getGeminiKeyStatus().catch(() => false);
      if (!hasKey) {
        setNotice("Gemini API anahtarı ekli olmadığı için mobil not işlenemedi.");
        return;
      }

      const noteContent = item.title || "Mobil İstek";
      const userPrompt = noteContent.trim();

      setNotice(`📲 Mobilden gelen not ACK AI ile işleniyor: "${userPrompt.slice(0, 40)}"`);

      const { context } = await collectAckContext(userPrompt);
      const userMsg: AiMessage = { role: "user", text: redactSecrets(userPrompt) };
      const reply = await sendGeminiMessage([userMsg], "fast", context, false, []);
      const cleanReply = redactSecrets(reply.text.trim());
      const modelMsg: AiMessage = {
        role: "model",
        text: cleanReply,
        sources: [...new Set(context.map(c => c.source))],
      };

      const threadId = crypto.randomUUID();
      const now = Date.now();
      const newThread: Conversation = {
        id: threadId,
        title: "📲 " + userPrompt.slice(0, 50),
        createdAt: now,
        updatedAt: now,
        messages: [userMsg, modelMsg],
        model: "fast",
      };

      await saveConversation(newThread);
      window.dispatchEvent(new CustomEvent("ack-conversations-changed", { detail: { selectId: threadId } }));

      await phoneRequest("handled", { id: item.id }).catch(() => {});
      const currentList = loadInboxIndex() ?? [];
      saveInboxIndex(currentList.map(i => i.id === item.id ? { ...i, handled: 1 } : i));
      recordActivity({
        source: "inbox",
        recordId: item.id,
        label: userPrompt,
        kind: "processed",
      });
      window.dispatchEvent(new Event("ack-data-changed"));

      const shortSummary = cleanReply.slice(0, 120).replace(/\s+/g, " ");
      showDesktopNotification("ACK AI: Mobilden notun işlendi", `"${userPrompt.slice(0, 35)}": ${shortSummary}`, `ai:${threadId}`);
      setNotice(`🤖 ACK AI: Mobilden attığın "${userPrompt.slice(0, 35)}" işlendi! Çıktı sohbette hazır.`);
    } catch (err) {
      setNotice(`ACK AI mobil notunu işleyemedi: ${err instanceof Error ? err.message : "Hata oluştu"}`);
    } finally {
      processingAiIds.current.delete(item.id);
    }
  };

  useEffect(() => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    const checkIncomingItems = (overrideList?: InboxReference[]) => {
      const inboxList = overrideList || loadInboxIndex();
      if (!inboxList) return;

      // 1. Unhandled AI Prompts: Process in background and notify with output
      const unhandledAi = inboxList.find(item => !item.handled && item.kind === "ai_prompt" && !processingAiIds.current.has(item.id));
      if (unhandledAi) {
        void processMobileAiPrompt(unhandledAi);
      }

      // 2. Unhandled other incoming items (text, link, audio, image, file): Notify on PC open / sync
      const unhandledNonAi = inboxList.filter(item => !item.handled && item.kind !== "ai_prompt" && !notifiedPhoneItems.current.has(item.id));
      for (const item of unhandledNonAi) {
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

    let phoneOnline = false;
    const processMobileRelayQueries = async () => {
      if (!phoneOnline) return;
      try {
        const res = await phoneRequest<{ queries: RelayPendingQuery[] }>("ai_pending");
        if (!res?.queries?.length) return;
        const hasKey = await getGeminiKeyStatus().catch(() => false);
        for (const q of res.queries) {
          if (processingAiIds.current.has(q.id)) continue;
          processingAiIds.current.add(q.id);
          void (async () => {
            try {
              await executeRelayQuery(q, {
                hasKey,
                collectContext: collectAckContext,
                sendMessage: sendGeminiMessage,
                sendReply: (payload) => phoneRequest("ai_reply", payload),
              });
            } finally {
              processingAiIds.current.delete(q.id);
            }
          })();
        }
      } catch {}
    };

    const refreshInboxNow = async () => {
      try {
        const res = await phoneRequest<{ items: InboxReference[] }>("inbox");
        phoneOnline = true;
        if (res?.items && Array.isArray(res.items)) {
          saveInboxIndex(res.items);
          checkIncomingItems(res.items);
        }
        void processMobileRelayQueries();
      } catch {
        phoneOnline = false;
      }
    };

    const onChanged = () => checkIncomingItems();
    void refreshInboxNow();
    window.addEventListener("ack-data-changed", onChanged);
    window.addEventListener("ack-inbox-updated", onChanged);
    const initialTimer = window.setTimeout(refreshInboxNow, 2000);
    const pollInterval = window.setInterval(refreshInboxNow, 25000);
    const relayInterval = window.setInterval(processMobileRelayQueries, 12000);

    return () => {
      window.removeEventListener("ack-data-changed", onChanged);
      window.removeEventListener("ack-inbox-updated", onChanged);
      window.clearTimeout(initialTimer);
      window.clearInterval(pollInterval);
      window.clearInterval(relayInterval);
    };
  }, []);

  useEffect(() => {
    const prefetch = () => {
      for (const load of PAGE_PRELOADERS) {
        void load().catch(() => {});
      }
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(prefetch, { timeout: 800 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 350);
    return () => window.clearTimeout(timer);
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

  const pageViews: Record<Page, ReactNode> = {
    home: <Dashboard targetId={page === "home" ? route.target.id : undefined} projects={projects} refreshMs={preferences.pcRefreshMs} onNavigate={navigate} onAskAi={askAi} />,
    ai: (
      <div className="ai-workspace-page ai-minimal-workspace">
        <header className="ai-minimal-topbar">
          <div className="ai-minimal-topbar-left">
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
            {!aiHistoryOpen && (
              <button
                className="ai-topbar-icon-btn"
                type="button"
                disabled={!history.ready || aiBusy || history.mutating}
                onClick={() => { setAiPrompt(undefined); history.newChat(); }}
                aria-label="Yeni sohbet başlat"
                title="Yeni sohbet"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                </svg>
              </button>
            )}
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
    tasks: <Tasks fullPage initialId={page === "tasks" ? route.target.id : undefined} focusNew={page === "tasks" && route.target.intent === "new-task"} initialDate={page === "tasks" ? route.target.date : undefined} />,
    projects: projectsView,
    notes: <Notes initialId={page === "notes" ? route.target.id : undefined} createNew={page === "notes" && route.target.intent === "new-note"} />,
    media: <MediaTracker />,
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
        <div className="app-shell" inert={restoring}>
          <Sidebar activePage={page} onNavigate={setPage} />
          <div className="main-column">
            <TitleBar />
            <main className={"main-content " + (page === "home" ? "dashboard-main" : "")}>
              {(desktopInitialized.current || desktop.visible) && (
                <>
                  {visitedPages.map(warmPage => (
                    <div
                      key={tabSerials[warmPage] ? `${warmPage}-${tabSerials[warmPage]}` : warmPage}
                      style={{ display: page === warmPage ? "block" : "none", height: warmPage === "ai" ? "100%" : undefined }}
                    >
                      <Suspense fallback={pageFallback}>
                        {pageViews[warmPage] ?? pageViews.home}
                      </Suspense>
                    </div>
                  ))}
                  {!KEEP_ALIVE_SET.has(page) && (
                    <div key={route.serial}>
                      <Suspense fallback={pageFallback}>
                        {pageViews[page] ?? pageViews.home}
                      </Suspense>
                    </div>
                  )}
                </>
              )}
            </main>
            {desktop.visible && !restoring && <FooterTicker hidePomodoro={page === "home"} />}
          </div>
          <PhoneCommands paused={restoring} onNotice={setNotice} />
          <UpdateNotice blocked={restoring || aiBusy} hidden={page === "settings"} />
          <UndoToast />
          {notice && <div className="toast" role="status"><Icon name="info" size={17} />{notice}</div>}
        </div>
      </div>
      {restoring && <div className="restore-overlay" role={restoreBlocked ? "alert" : "status"}>{restoreBlocked ? "Geri yükleme kurtarılamadı. Kurtarma kaydı korunuyor. ACKDeck'i kapatıp yeniden açın; kurtarma tamamlanana kadar değişiklik yapamazsınız." : "Veriler güvenli biçimde geri yükleniyor. Lütfen bekleyin."}</div>}
    </>
  );
}

export default App;
