import { validStudyReminders } from "../shared/reminderSync";
import { validNotificationPreferences } from "../shared/notificationPreferences";
import { useEffect } from "react";
import {
  configurePhone,
  getMobileAiKeyStatus,
  phoneRequest,
  phoneStatus,
  provisionMobileAi,
} from "./phoneClient";
import { getGeminiKeyStatus } from "./geminiClient";
import { synchronizePhone, pausePhoneSync, isPhoneSyncRunning } from "./phoneSync";
import { saveInboxIndex, type InboxReference } from "./productIntelligence";
import { loadPrayerConfig, applyRemotePrayerConfig } from "./prayerStore";
import { loadNoteOrder, applyRemoteNoteOrder } from "./noteOrderStore";
import { loadStudyReminders, STUDY_REMINDER_KEY } from "./studyReminderStore";
import { loadNotificationPreferences, saveNotificationPreferences } from "./notificationStore";
import { desktopAiUsage, syncCloudAiUsage } from "./aiQuotaStore";
import { pollAndProcessDeck, resetDeckPushCache } from "./deckClient";
import { DESKTOP_SYNC_REFRESH_EVENT, type DesktopRefreshDetail } from "./desktopRefresh";

const PAUSE_MESSAGE=/güvenli biçimde duraklatıldı/;

export function usePhoneCompanion(paused:boolean,onError:(message:string)=>void,_visible=true){
  useEffect(()=>{
    let active=true,enabled=false,timer:ReturnType<typeof setInterval>|undefined,heartbeatTimer:ReturnType<typeof setInterval>|undefined,deckTimer:ReturnType<typeof setInterval>|undefined,deckIdleTimer:ReturnType<typeof setInterval>|undefined,changeTimer:ReturnType<typeof setTimeout>|undefined;
    let inFlight=false,deckInFlight=false,lastErrorAlert=0,consecutiveFailures=0;
    let lastSentConfigHash = "", heartbeatId = 0;
    const preferenceKey = "ack-deck.phone-preference-base.v1";

    function stopDeckLoop(){
      clearInterval(deckTimer);
      deckTimer=undefined;
    }

    function stopDeckIdleLoop(){
      clearInterval(deckIdleTimer);
      deckIdleTimer=undefined;
    }

    async function runDeckTick(){
      if(!active||!enabled||paused||deckInFlight)return;
      deckInFlight=true;
      try{
        const keepFast = await pollAndProcessDeck();
        if(keepFast){
          if(!deckTimer){
            deckTimer=setInterval(()=>void runDeckTick(), 800);
          }
        }else{
          stopDeckLoop();
        }
      }catch(err){
        console.warn("[ACKDeck Deck]", err);
      }finally{
        deckInFlight=false;
      }
    }

    function ensureDeckLoop(){
      if(!active||!enabled||paused)return;
      if(!deckTimer){
        void runDeckTick();
        deckTimer=setInterval(()=>void runDeckTick(), 800);
      }
    }

    async function sendHeartbeat(forceOffline=false, forceFull=false){
      if(!active||!enabled)return;
      if(forceOffline||paused){
        try{await phoneRequest("heartbeat",{offline:true});}catch{}
        return;
      }
      try{
        const id = ++heartbeatId;
        const prayer = loadPrayerConfig();
        const studyRem = loadStudyReminders();
        const notif = loadNotificationPreferences();
        const noteOrder = loadNoteOrder();
        const desktopUsage = desktopAiUsage();
        const payloadStr = JSON.stringify({ desktopUsage, prayer, study: !studyRem.locked ? studyRem.entries : null, notif, noteOrder });

        let body: Record<string, unknown>;
        if (forceFull || payloadStr !== lastSentConfigHash) {
          body = {
            desktopUsage, prayerConfig: prayer,
            ...(!studyRem.locked ? { studyReminders: studyRem.entries } : {}),
            notificationPreferences: notif,
            preferenceBase: JSON.parse(window.localStorage.getItem(preferenceKey) ?? "{}"),
            ...(noteOrder ? { noteOrder } : {}),
          };

        } else {
          body = { keepalive: true };
        }

        const res = await phoneRequest<{ ok: boolean; studyReminders?: unknown; notificationPreferences?: unknown; deckActive?: boolean; cloudAiUsage?: { date: string; fast: number; powerful: number }; prayerConfig?: unknown; noteOrder?: unknown }>("heartbeat", body);
        if (!active || !enabled || paused || id !== heartbeatId || window.localStorage.getItem("ack-deck.restore-journal.v1")) return;
        const currentStudy = loadStudyReminders();
        if (res?.ok && !currentStudy.locked && !studyRem.locked &&
          JSON.stringify(currentStudy.entries) === JSON.stringify(studyRem.entries) &&
          JSON.stringify(loadNotificationPreferences()) === JSON.stringify(notif) &&
          validStudyReminders(res.studyReminders) && validNotificationPreferences(res.notificationPreferences)) {
          if (JSON.stringify(studyRem.entries) !== JSON.stringify(res.studyReminders)) {
            window.localStorage.setItem(STUDY_REMINDER_KEY, JSON.stringify(res.studyReminders));
            window.dispatchEvent(new Event("ack-data-changed"));
          }
          if (JSON.stringify(notif) !== JSON.stringify(res.notificationPreferences) &&
              !saveNotificationPreferences(res.notificationPreferences)) throw new Error("Bildirim tercihleri kaydedilemedi.");
          window.localStorage.setItem(preferenceKey, JSON.stringify({
            studyReminders: res.studyReminders, notificationPreferences: res.notificationPreferences,
          }));
          lastSentConfigHash = payloadStr;
        }
        if (res?.deckActive) {
          ensureDeckLoop();
        }
        if (res?.cloudAiUsage) {
          syncCloudAiUsage(res.cloudAiUsage);
        }
        if (res?.prayerConfig && applyRemotePrayerConfig(res.prayerConfig)) {
          lastSentConfigHash = "";
        }
        if (res?.noteOrder && applyRemoteNoteOrder(res.noteOrder)) {
          lastSentConfigHash = "";
        }
      }catch(err){
        console.warn("[ACKDeck Heartbeat]",err);
      }
    }

    async function run(manual = false): Promise<string | null> {
      if(!active||!enabled||paused||inFlight)return null;
      inFlight=true;
      try{
        let syncError: unknown;
        try { await synchronizePhone(); } catch (error) { syncError = error; }
        if (!active || !enabled || paused || window.localStorage.getItem("ack-deck.restore-journal.v1")) return null;
        const result=await phoneRequest<{commands:unknown[]}>("commands");
        if(active&&result.commands.length)window.dispatchEvent(new CustomEvent("ack-phone-commands",{detail:result.commands}));
        const inboxRes=await phoneRequest<{items:unknown[]}>("inbox").catch(()=>null);
        if(active&&inboxRes&&Array.isArray(inboxRes.items)){
          saveInboxIndex(inboxRes.items as InboxReference[]);
          window.dispatchEvent(new Event("ack-inbox-updated"));
        }
        if (syncError) throw syncError;
        consecutiveFailures=0;
        return null;
      }catch(err){
        const reason=err instanceof Error?err.message:typeof err==="string"?err:"";
        // A visibility/restore change intentionally interrupts an in-flight sync via the pause guard.
        // That is not a failure: the next run (≤30 s) continues from the durable queue.
        if(PAUSE_MESSAGE.test(reason))return null;
        console.warn("[ACKDeck Phone Sync]", err);
        consecutiveFailures++;
        const now = Date.now();
        const detail=/[çğıöşüÇĞİÖŞÜ]/.test(reason)&&reason.length<=120?` (${reason.replace(/[.\s]+$/,"")})`:"";
        const message = !navigator.onLine
          ? "Çevrimdışı — bağlantı gelince eşitlenecek."
          : `Telefon eşitlemesi tamamlanamadı${detail}. Yerel kayıtlar korunuyor.`;
        if (manual) return message;
        // Transient network drops (sleep/wake, Wi-Fi switch) recover on the next interval.
        // Only alert after 3 consecutive failures (~1.5 min) and at most once per 5 minutes.
        if(active && consecutiveFailures>=3 && now - lastErrorAlert > 300000){
          lastErrorAlert = now;
          onError(message);
        }
        return message;
      }finally{
        inFlight=false;
      }
    }
    async function configure(){
      pausePhoneSync(true);
      try{
        const status=await phoneStatus();
        if(!active)return;
        enabled=status.enabled&&status.configured&&window.localStorage.getItem("ack-deck.phone-restore-review.v1")===null;
        clearInterval(timer);
        clearInterval(heartbeatTimer);
        stopDeckLoop();
        stopDeckIdleLoop();
        resetDeckPushCache();
        pausePhoneSync(paused||!enabled);
        if(enabled&&!paused){
          void sendHeartbeat(false,true);
          heartbeatTimer=setInterval(()=>void sendHeartbeat(),20000);
          deckIdleTimer=setInterval(()=>{ if(!deckTimer) void runDeckTick(); }, 10000);
          void run();
          timer=setInterval(()=>void run(),30000);
          void (async()=>{
            try{
              const [hasLocalKey,cloudStatus]=await Promise.all([
                getGeminiKeyStatus().catch(()=>false),
                getMobileAiKeyStatus().catch(()=>null),
              ]);
              if(active&&hasLocalKey&&cloudStatus&&!cloudStatus.configured){
                await provisionMobileAi();
              }
            }catch{}
          })();
        }
      }catch{
        enabled=false;
        clearInterval(timer);
        clearInterval(heartbeatTimer);
        stopDeckLoop();
        stopDeckIdleLoop();
      }
    }
    const pauseForRestore=(event:Event)=>{if((event as CustomEvent).detail===true)pausePhoneSync(true);};
    const restored=()=>{pausePhoneSync(true);enabled=false;clearInterval(timer);clearInterval(heartbeatTimer);stopDeckLoop();stopDeckIdleLoop();try{window.localStorage.setItem("ack-deck.phone-restore-review.v1","true");}catch{}void phoneStatus().then(status=>status.enabled?configurePhone(status.url,false):undefined).then(()=>window.dispatchEvent(new Event("ack-phone-configured"))).catch(()=>{});};
    const onPrayerLogsChanged=()=>{if(active&&enabled&&!paused&&!isPhoneSyncRunning()){void sendHeartbeat(false,true);void run();}};
    const onNotifChanged=()=>{if(active&&enabled&&!paused)void sendHeartbeat(false,true);};
    window.addEventListener("ack-notification-preferences-changed",onNotifChanged);
    const onDataChanged=()=>{
      if(active&&enabled&&!paused&&!isPhoneSyncRunning()){
        clearTimeout(changeTimer);
        changeTimer=setTimeout(()=>void run(),400);
      }
    };
    const onWindowFocus=()=>{if(active&&enabled&&!paused){void sendHeartbeat();void run();}};
    const onOnline=()=>{void run();};
    const onManualSyncRefresh=(event:Event)=>{
      if(!active||!enabled||paused)return;
      const detail=(event as CustomEvent<DesktopRefreshDetail>).detail;
      const task=(async()=>{
        const [,syncErr]=await Promise.all([sendHeartbeat(false,true),run(true)]);
        if(syncErr)detail?.reportError?.(syncErr);
      })();
      detail?.register?.(task);
    };

    const onBeforeUnload = () => {
      if (enabled) {
        try {
          void phoneRequest("heartbeat", { offline: true });
        } catch {}
      }
    };

    window.addEventListener("ack-data-restored",restored);
    window.addEventListener("ack-restore-active",pauseForRestore);
    window.addEventListener("ack-phone-configured",configure);
    window.addEventListener("ack-prayer-logs-changed",onPrayerLogsChanged);
    window.addEventListener("ack-data-changed",onDataChanged);
    window.addEventListener("focus",onWindowFocus);
    window.addEventListener("online",onOnline);
    window.addEventListener(DESKTOP_SYNC_REFRESH_EVENT,onManualSyncRefresh);
    window.addEventListener("beforeunload",onBeforeUnload);
    void configure();

    return()=>{
      active=false;
      pausePhoneSync(true);
      clearInterval(timer);
      clearInterval(heartbeatTimer);
      stopDeckLoop();
      stopDeckIdleLoop();
      clearTimeout(changeTimer);
      window.removeEventListener("ack-data-restored",restored);
      window.removeEventListener("ack-restore-active",pauseForRestore);
      window.removeEventListener("ack-phone-configured",configure);
      window.removeEventListener("ack-notification-preferences-changed",onNotifChanged);
      window.removeEventListener("ack-prayer-logs-changed",onPrayerLogsChanged);
      window.removeEventListener("ack-data-changed",onDataChanged);
      window.removeEventListener("focus",onWindowFocus);
      window.removeEventListener("online",onOnline);
      window.removeEventListener(DESKTOP_SYNC_REFRESH_EVENT,onManualSyncRefresh);
      window.removeEventListener("beforeunload",onBeforeUnload);
    };
  },[paused,onError]);
}
