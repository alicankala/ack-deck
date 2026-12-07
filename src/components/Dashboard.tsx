import { PrayerWidget } from "./PrayerWidget";
import { DormMenuCard } from "./DormMenuCard";
import { DashboardTasksCard } from "./DashboardTasksCard";
import { loadSubscriptions } from "../subscriptionStore";
import { scheduleDate } from "../../shared/recurrence";
import { loadStudyAttendance, setStudyBlockStatus, cycleAttendanceStatus } from "../../shared/studyAttendance";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Header } from "./Header";
import { PomodoroTimer } from "./PomodoroTimer";
import { MatchWidget } from "./MatchWidget";
import { Icon } from "./Icon";
import { loadDashboardData, resolveDateOnDayChange, todayTasks } from "../dashboardData";
import { buildNextSessionCard, buildRecentContentCard, buildSubscriptionsSummary } from "../dashboardOverview";
import { localDateKey } from "../taskStore";
import { loadStudyPrograms } from "../studyProgramStore";
import { studyBlocks, WEEKDAY_SHORT } from "../../shared/studyPrograms";
import { weekDates } from "../../shared/weeklyPlan";
import type { Project } from "../projectStore";
import type { NavigationTarget } from "../navigation";

type Props = { projects: Project[]; refreshMs: number; onNavigate: (target: NavigationTarget) => void; onAskAi: (text: string) => void; targetId?: string; };
function AiStart({ onAskAi }: Pick<Props, "onAskAi">) {
  const [draft, setDraft] = useState("");
  const submitting = useRef(false);
  function ask(text: string) { if (!text.trim() || submitting.current) return; submitting.current = true; onAskAi(text.trim()); }
  function submit(event: FormEvent) { event.preventDefault(); ask(draft); }
  return <section className="dashboard-ai surface" aria-labelledby="dashboard-ai-heading">
    <div className="dashboard-ai-title"><span className="dashboard-ai-icon"><Icon name="spark" size={23} /></span><div><h2 id="dashboard-ai-heading">ACK AI</h2><p>Bir sonraki adımını birlikte planlayalım.</p></div></div>
    <form onSubmit={submit}><label className="sr-only" htmlFor="dashboard-ai-prompt">ACK AI mesajı</label><textarea id="dashboard-ai-prompt" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} rows={3} maxLength={8000} placeholder="Bana ne yapmak istediğini yaz..." /><div className="dashboard-ai-send"><small>Enter ile gönder · İşlemler için onayın istenir.</small><button className="button button-primary" type="submit" disabled={!draft.trim()}>Gönder <Icon name="arrowRight" size={16} /></button></div></form>
  </section>;
}
export function Dashboard({ onNavigate, onAskAi, targetId }: Props) {
  const [data, setData] = useState(loadDashboardData), [now, setNow] = useState(() => new Date());
  const [studyData, setStudyData] = useState(loadStudyPrograms);
  const [subsData, setSubsData] = useState(loadSubscriptions);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    if (targetId === "prayer") {
      const el = document.getElementById("prayer-widget");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("prayer-widget-highlight");
        const timer = setTimeout(() => el.classList.remove("prayer-widget-highlight"), 2500);
        return () => clearTimeout(timer);
      }
    }
  }, [targetId]);
  useEffect(() => {
    let frameId: number | null = null;
    const refresh = () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        setData(loadDashboardData());
        setStudyData(loadStudyPrograms());
        setSubsData(loadSubscriptions());
        frameId = null;
      });
    };
    window.addEventListener("ack-data-changed", refresh);
    window.addEventListener("ack-media-changed", refresh);
    window.addEventListener("ack-recents-changed", refresh);
    const syncNow = () => setNow(new Date());
    const onVisibility = () => {
      if (document.visibilityState === "visible") syncNow();
    };
    window.addEventListener("focus", syncNow);
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => {
      if (!document.hidden) syncNow();
    }, 60_000);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      window.removeEventListener("ack-data-changed", refresh);
      window.removeEventListener("ack-media-changed", refresh);
      window.removeEventListener("ack-recents-changed", refresh);
      window.removeEventListener("focus", syncNow);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, []);
  const daily = todayTasks(data.tasks.entries, now);
  const allBlocks = studyBlocks(studyData.entries, now);
  const todayDateStr = localDateKey(now);
  const [selectedDate, setSelectedDate] = useState<string>(todayDateStr);
  const prevTodayRef = useRef<string>(todayDateStr);
  useEffect(() => {
    const prevToday = prevTodayRef.current;
    if (prevToday !== todayDateStr) {
      prevTodayRef.current = todayDateStr;
      const nextWeekDates = weekDates(new Date(todayDateStr + "T12:00:00"));
      setSelectedDate((current) => resolveDateOnDayChange(current, prevToday, todayDateStr, nextWeekDates));
    }
  }, [todayDateStr]);
  const [attendance, setAttendance] = useState(() => loadStudyAttendance());
  const bottomSplitRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const row = bottomSplitRef.current;
    if (!row) return;
    const matchCard = row.querySelector<HTMLElement>(".dashboard-matches-card");
    if (!matchCard) return;
    const syncHeight = () => {
      if (matchCard.dataset.expanded === "true" || matchCard.querySelector('[aria-expanded="true"]')) return;
      const h = Math.round(matchCard.getBoundingClientRect().height);
      if (h > 0) row.style.setProperty("--pomodoro-synced-height", `${h}px`);
    };
    syncHeight();
    const ro = new ResizeObserver(syncHeight);
    ro.observe(matchCard);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const handleAtt = () => setAttendance(loadStudyAttendance());
    window.addEventListener("ack-study-attendance-changed", handleAtt);
    window.addEventListener("ack-data-changed", handleAtt);
    return () => {
      window.removeEventListener("ack-study-attendance-changed", handleAtt);
      window.removeEventListener("ack-data-changed", handleAtt);
    };
  }, []);
  function toggleStudyBlock(blockId: string, desiredStatus?: "attended" | "skipped") {
    const current = attendance[blockId]?.status;
    const nextStatus = desiredStatus
      ? (current === desiredStatus ? null : desiredStatus)
      : cycleAttendanceStatus(current);
    setAttendance(setStudyBlockStatus(blockId, nextStatus));
  }
  const todayStudyBlocks = allBlocks.filter(b => b.date === todayDateStr);
  const curWeekDates = weekDates(now);

  const getTasksForDate = (dateStr: string) => {
    return data.tasks.entries.filter(t => {
      if (t.completed) return false;
      if (t.recurrence) {
        return scheduleDate(t, new Date(dateStr + "T12:00:00").getTime()) === dateStr;
      }
      return t.dueDate === dateStr;
    });
  };

  const weekDays = curWeekDates.map(dStr => {
    const d = new Date(dStr + "T12:00:00");
    const dayOfWeek = (d.getDay() + 6) % 7;
    const studyCount = allBlocks.filter(b => b.date === dStr).length;
    const taskCount = getTasksForDate(dStr).length;
    return {
      date: dStr,
      shortLabel: WEEKDAY_SHORT[dayOfWeek],
      dayNum: d.getDate(),
      studyCount,
      taskCount,
      count: studyCount + taskCount,
    };
  });

  const isSelectedToday = selectedDate === todayDateStr;
  const displayedStudyBlocks = allBlocks.filter(b => b.date === selectedDate);
  const displayedTasks = getTasksForDate(selectedDate);

  const selectedDateLabel = (() => {
    try {
      const [y, m, d] = selectedDate.split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" });
    } catch {
      return selectedDate;
    }
  })();

  const timelineItems = [
    ...displayedStudyBlocks.map(b => ({
      kind: "study" as const,
      id: b.id,
      time: b.time,
      endTime: b.endTime,
      label: b.label,
      topic: b.topic,
    })),
    ...displayedTasks.map(t => ({
      kind: "task" as const,
      id: t.id,
      time: t.dueTime,
      text: t.text,
      completed: t.completed,
    })),
  ].sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));

  const nextSessionCard = buildNextSessionCard({
    now,
    todayDateStr,
    todayStudyBlocks,
    allBlocks,
    studyPrograms: studyData.entries,
    todayTasksForDate: getTasksForDate(todayDateStr),
    daily,
    attendance,
  });

  const hasActiveStudyProgram = studyData.entries.some(p => p.active);
  const totalWeekLessons = allBlocks.length;
  const attendedWeekLessons = allBlocks.filter(b => attendance[b.id]?.status === "attended").length;
  const skippedWeekLessons = allBlocks.filter(b => attendance[b.id]?.status === "skipped").length;
  const pendingWeekLessons = Math.max(0, totalWeekLessons - attendedWeekLessons - skippedWeekLessons);
  const weekProgressPct = totalWeekLessons > 0 ? Math.round((attendedWeekLessons / totalWeekLessons) * 100) : 0;
  const weekSkippedPct = totalWeekLessons > 0 ? Math.min(100 - weekProgressPct, Math.round((skippedWeekLessons / totalWeekLessons) * 100)) : 0;

  const recentContentCard = buildRecentContentCard(data.media, data.notes, now.getTime());
  const { subMonthlyBadge, subCardTitle, subCardMeta } = buildSubscriptionsSummary(subsData.entries);

  return (
    <div className="dashboard work-dashboard">
      <Header />
      <div className="dashboard-workbench">
        {/* Üst Şerit: 4 Eşit Özet Kartı */}
        <div className="dashboard-overview live-status-overview" aria-label="Canlı durum özeti">
          <button
            type="button"
            className={`live-overview-card tone-${nextSessionCard.tone}`}
            onClick={() => onNavigate(nextSessionCard.target)}
          >
            <span className="overview-icon"><Icon name={nextSessionCard.icon} size={20} /></span>
            <span className="live-overview-body">
              <span className="live-overview-top">
                <span className="live-overview-eyebrow">{nextSessionCard.eyebrow}</span>
                <span className="live-overview-badge">{nextSessionCard.badge}</span>
              </span>
              <strong className="live-overview-title" title={nextSessionCard.title}>{nextSessionCard.title}</strong>
              <small className="live-overview-meta">{nextSessionCard.meta}</small>
            </span>
          </button>

          <button
            type="button"
            className="live-overview-card tone-progress"
            onClick={() => onNavigate({ page: "calendar" })}
          >
            <span className="overview-icon"><Icon name="layers" size={20} /></span>
            <span className="live-overview-body">
              <span className="live-overview-top">
                <span className="live-overview-eyebrow">
                  {totalWeekLessons > 0 ? "Haftalık ders ilerlemesi" : "Haftalık ders planı"}
                </span>
                <span className="live-overview-badge">
                  {totalWeekLessons > 0 ? `%${weekProgressPct}` : hasActiveStudyProgram ? "Bu hafta boş" : "Planla"}
                </span>
              </span>
              <strong className="live-overview-title">
                {totalWeekLessons > 0
                  ? `${attendedWeekLessons} / ${totalWeekLessons} ders çalışıldı`
                  : hasActiveStudyProgram
                    ? "Bu hafta ders yok"
                    : "Ders programı eklenmedi"}
              </strong>
              {totalWeekLessons > 0 ? (
                <span className="live-progress-wrap">
                  <span className="live-progress-track" aria-hidden="true">
                    <span className="live-progress-fill is-attended" style={{ width: `${weekProgressPct}%` }} />
                    {weekSkippedPct > 0 && (
                      <span className="live-progress-fill is-skipped" style={{ width: `${weekSkippedPct}%` }} />
                    )}
                  </span>
                  <small className="live-overview-meta">
                    {pendingWeekLessons === 0 && skippedWeekLessons === 0
                      ? "Haftanın tüm dersleri tamamlandı ✓"
                      : `${pendingWeekLessons} bekliyor${skippedWeekLessons > 0 ? ` · ${skippedWeekLessons} çalışılmadı` : ""}`}
                  </small>
                </span>
              ) : (
                <small className="live-overview-meta">
                  {hasActiveStudyProgram ? "Aktif programın Aylık Plan'da kayıtlı" : "Aylık Plan'dan ders çizelgesi ekle"}
                </small>
              )}
            </span>
          </button>

          <button
            type="button"
            className="live-overview-card tone-recent"
            onClick={() => onNavigate(recentContentCard.target)}
          >
            <span className="overview-icon"><Icon name={recentContentCard.icon} size={20} /></span>
            <span className="live-overview-body">
              <span className="live-overview-top">
                <span className="live-overview-eyebrow">{recentContentCard.eyebrow}</span>
                <span className="live-overview-badge">{recentContentCard.badge}</span>
              </span>
              <strong className="live-overview-title" title={recentContentCard.title}>{recentContentCard.title}</strong>
              <small className="live-overview-meta">{recentContentCard.meta}</small>
            </span>
          </button>

          <button
            type="button"
            className="live-overview-card tone-subs"
            onClick={() => onNavigate({ page: "subscriptions" })}
          >
            <span className="overview-icon"><Icon name="archive" size={20} /></span>
            <span className="live-overview-body">
              <span className="live-overview-top">
                <span className="live-overview-eyebrow">Abonelikler</span>
                <span className="live-overview-badge">{subMonthlyBadge}</span>
              </span>
              <strong className="live-overview-title" title={subCardTitle}>{subCardTitle}</strong>
              <small className="live-overview-meta">{subCardMeta}</small>
            </span>
          </button>
        </div>

        {/* Sol Ana Sütun: Haftalık Çizelge + (Görevler & ACK AI) */}
        <div className="dashboard-main-stack">

          {/* Haftalık Çizelge (Üstte) */}
          <section className="dashboard-weekly-preview surface" aria-labelledby="dashboard-weekly-heading">
            <div className="dashboard-section-top">
              <div className="weekly-preview-title">
                <span className="overview-icon-small"><Icon name="grid" size={18} /></span>
                <div>
                  <h2 id="dashboard-weekly-heading">Haftalık Çizelge</h2>
                </div>
              </div>
              <button type="button" className="dashboard-more" onClick={() => onNavigate({ page: "calendar" })}>
                Tüm planı aç <Icon name="arrowRight" size={14} />
              </button>
            </div>

            <div className="dashboard-schedule-vertical-layout">
              {/* Üstte: Haftanın Günleri Şeridi (İlk SS) */}
              <div className="schedule-week-strip-box">
                <div className="week-mini-strip-compact">
                  {weekDays.map(day => (
                    <button
                      key={day.date}
                      type="button"
                      className={`week-mini-cell ${day.date === selectedDate ? "is-selected" : ""} ${day.date === todayDateStr ? "is-today" : ""}`}
                      onClick={() => setSelectedDate(day.date)}
                      title={`${day.shortLabel} ${day.dayNum}: ${day.count > 0 ? `${day.count} ders oturumu` : "Ders yok"}`}
                    >
                      <span className="mini-cell-day">{day.shortLabel}</span>
                      <span className="mini-cell-num">{day.dayNum}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Altta: Seçilen Günün Oturum ve İşleri (İkinci SS) */}
              <div className="schedule-day-feed-box">
                <div className="schedule-column-title" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <span className="column-dot" />
                    <strong>{isSelectedToday ? "Bugünkü Oturumlar & İşler" : `${selectedDateLabel} Programı`}</strong>
                  </div>
                  {!isSelectedToday && (
                    <button
                      type="button"
                      className="dashboard-text-button"
                      style={{ fontSize: "0.76rem", padding: "0.2rem 0.5rem", height: "auto", minHeight: "auto" }}
                      onClick={() => setSelectedDate(todayDateStr)}
                    >
                      Bugüne dön
                    </button>
                  )}
                </div>

                {timelineItems.length > 0 ? (
                  <div className="schedule-timeline-list">
                    {timelineItems.map(item => (
                      <div
                        key={item.id}
                        className={`schedule-timeline-item ${item.kind === "study" ? "session-study" : "session-task"} ${item.kind === "task" && item.completed ? "is-completed" : ""}`}
                      >
                        <span className="timeline-clock">
                          {item.kind === "study" ? `${item.time} – ${item.endTime}` : item.time || "Tüm gün"}
                        </span>
                        <div className="timeline-content">
                          <strong>{item.kind === "study" ? item.label : item.text}</strong>
                          {item.kind === "study" && item.topic ? <small>{item.topic}</small> : null}
                          {item.kind === "study" && attendance[item.id]?.status && (
                            <div style={{ marginTop: "4px" }}>
                              {attendance[item.id]?.status === "attended" ? (
                                <span className="timeline-status-badge is-attended" style={{ fontSize: "0.78rem", color: "#34d399", fontWeight: 600 }}>
                                  ✓ Çalışıldı
                                </span>
                              ) : attendance[item.id]?.status === "skipped" ? (
                                <span className="timeline-status-badge is-skipped" style={{ fontSize: "0.78rem", color: "#f87171", fontWeight: 600 }}>
                                  ✗ Çalışılmadı
                                </span>
                              ) : null}
                            </div>
                          )}
                        </div>
                        <span className={`timeline-tag ${item.kind === "study" ? "" : "task-tag"}`}>
                          {item.kind === "study" ? "Ders" : "Görev"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="schedule-today-empty">
                    <p>{isSelectedToday ? "Bugün için ders veya görev bulunmuyor." : `${selectedDateLabel} için planlı ders veya görev yok.`}</p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {feedback && <p className="tool-feedback error" role="alert">{feedback}</p>}

          <div className="dashboard-start-grid">
            <DashboardTasksCard
              todayDateStr={todayDateStr}
              tasksLoad={data.tasks}
              todayStudyBlocks={todayStudyBlocks}
              allBlocks={allBlocks}
              attendance={attendance}
              onToggleStudyBlock={toggleStudyBlock}
              onError={setFeedback}
            />

            <AiStart onAskAi={onAskAi} />
          </div>
        </div>

        {/* Sağ Yardımcı Sütun: Namaz Vakitleri + Günün Yemek Menüsü */}
        <div className="dashboard-right-column">
          <aside className="dashboard-grid-rail rail-prayer dashboard-right-rail" aria-label="Namaz vakitleri">
            <PrayerWidget />
          </aside>
          <aside className="dashboard-grid-rail rail-dorm dashboard-right-rail" aria-label="Günün yemek menüsü">
            <DormMenuCard />
          </aside>
        </div>

        {/* Alt Şerit: Pomodoro Odak Sayacı + Maç Takvimi Yan Yana */}
        <div className="dashboard-grid-row row-pomodoro dashboard-bottom-split" ref={bottomSplitRef}>
          <PomodoroTimer />
          <MatchWidget />
        </div>
      </div>
    </div>
  );
}
