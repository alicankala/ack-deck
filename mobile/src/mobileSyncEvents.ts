export function listenForSyncEvents(
  handleResumeSync: () => Promise<void>,
) {
  let resumeTimer: number | undefined;
  const triggerResumeCheck = () => {
    if (resumeTimer) clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(() => void handleResumeSync(), 120);
  };

  const onVisibilityChange = () => {
    if (!document.hidden) triggerResumeCheck();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("focus", triggerResumeCheck);
  const poller = setInterval(() => void handleResumeSync(), 30_000);
  return () => {
    if (resumeTimer) clearTimeout(resumeTimer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("focus", triggerResumeCheck);
    clearInterval(poller);
  };
}
