export function listenForSyncEvents(
  handleResumeSync: () => Promise<void>,
  checkOnlineStatus: () => Promise<void>,
  stopRecordingRef: { current: () => void },
) {
  let resumeTimer: number | undefined;
  const triggerResumeCheck = () => {
    if (resumeTimer) clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(() => void handleResumeSync(), 120);
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      stopRecordingRef.current();
    } else {
      triggerResumeCheck();
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("focus", triggerResumeCheck);
  const poller = setInterval(() => void checkOnlineStatus(), 60_000);
  return () => {
    if (resumeTimer) clearTimeout(resumeTimer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("focus", triggerResumeCheck);
    clearInterval(poller);
  };
}
