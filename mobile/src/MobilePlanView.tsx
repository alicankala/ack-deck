import { useState } from "react";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { SubscriptionLogo } from "../../shared/SubscriptionLogo";
import { ActionMenu } from "../../shared/ActionMenu";
import { MobileWeek } from "./ProductViews";
import { newSubscription } from "../../shared/SubscriptionForm";
import {
  money,
  moneyRounded,
  cycleLabel,
  paymentLabel,
  paymentShortLabel,
  paymentOccurrence,
  daysUntilPayment,
  paymentCountdownLabel,
  monthlyTotals,
  yearlyTotals,
  subscriptionShares,
  sortSubscriptionsByRenewal,
  type Subscription,
} from "../../shared/subscriptions";
import type { CloudRecord, Mutation } from "../../shared/phone";

interface MobileCalendarViewProps {
  busy: boolean;
  records: CloudRecord[];
  studyReminders: { id: string; leadMinutes: number | null }[];
  onSaveMutation: (mutation: Mutation) => Promise<void>;
  onOpenTask: (row: CloudRecord) => void;
  onNewTaskOnDay: (day: string) => void;
  onOpenSubscription: (sub: Subscription) => void;
  onUpdateStudyReminder: (programId: string, leadMinutes: number | null) => void;
  onBack: () => void;
}

export function MobileCalendarView({
  busy,
  records,
  studyReminders,
  onSaveMutation,
  onOpenTask,
  onNewTaskOnDay,
  onOpenSubscription,
  onUpdateStudyReminder,
  onBack,
}: MobileCalendarViewProps) {
  return (
    <div className="mobile-calendar-page">
      <div className="mobile-plan-back-row">
        <button
          type="button"
          className="mobile-plan-back-btn"
          onClick={onBack}
          aria-label="Plan ekranına dön"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5m6-6-6 6 6 6" />
          </svg>
          <span>Plan</span>
        </button>
        <span className="mobile-plan-back-title">Aylık Plan</span>
      </div>
      <MobileWeek
        disabled={busy}
        onSave={onSaveMutation}
        records={records}
        onOpen={row => (row.kind === "subscriptions" ? onOpenSubscription(row.data as Subscription) : onOpenTask(row))}
        onNew={onNewTaskOnDay}
        getReminder={id => studyReminders.find(r => r.id === id)?.leadMinutes ?? null}
        onReminderChange={onUpdateStudyReminder}
      />
    </div>
  );
}

interface MobileSubscriptionsViewProps {
  busy: boolean;
  records: CloudRecord[];
  onOpenSubscription: (sub: Subscription) => void;
  onDeleteSubscription: (row: CloudRecord) => void;
}

export function MobileSubscriptionsView({
  busy,
  records,
  onOpenSubscription,
  onDeleteSubscription,
}: MobileSubscriptionsViewProps) {
  const [hiddenSubs, setHiddenSubs] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("ack-deck.mobile-hidden-subs.v1");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [showHiddenSubs, setShowHiddenSubs] = useState(false);

  function toggleHideSub(id: string) {
    setHiddenSubs(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      try {
        localStorage.setItem("ack-deck.mobile-hidden-subs.v1", JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  const allSubRows = records.filter(r => r.kind === "subscriptions" && !r.deleted);
  const sortedSubs = sortSubscriptionsByRenewal(allSubRows, r => r.data as Subscription);
  const visibleSubs = sortedSubs.filter(r => !hiddenSubs.includes(r.id));
  const hiddenSubRows = sortedSubs.filter(r => hiddenSubs.includes(r.id));

  const visibleSubEntries = visibleSubs.map(r => r.data as Subscription);
  const totals = monthlyTotals(visibleSubEntries);
  const annual = yearlyTotals(visibleSubEntries);
  const shares = subscriptionShares(visibleSubEntries, 4);
  const upcomingSubs = visibleSubEntries
    .filter(s => s.status === "active" && paymentOccurrence(s))
    .sort((a, b) => paymentOccurrence(a)!.at - paymentOccurrence(b)!.at);
  const nextUpcoming = upcomingSubs[0];
  const nextCountdown = nextUpcoming ? paymentCountdownLabel(nextUpcoming) : null;

  const activeSubCount = visibleSubEntries.filter(s => s.status === "active").length;

  return (
    <section className="phone-subscriptions" aria-label="Abonelikler">
      <header className="notebook-heading">
        <div>
          <h1>Abonelikler</h1>
          <p>
            {activeSubCount} aktif <span aria-hidden="true">·</span> {allSubRows.length} kayıt
          </p>
        </div>
        <button
          type="button"
          className="new-note-button"
          onClick={() => onOpenSubscription(newSubscription())}
        >
          <span>+ Yeni abonelik</span>
        </button>
      </header>

      <div className="subscription-totals">
            <div className="subscription-totals-head">
              <div className="subscription-totals-copy">
                <span className="subscription-totals-label">Aylık Karşılık</span>
                <div className="subscription-totals-amounts">
                  {totals.length > 0 ? (
                    totals.map(([c, a]) => (
                      <strong key={c}>{money(a, c)}</strong>
                    ))
                  ) : (
                    <strong>0,00 ₺</strong>
                  )}
                </div>
                {annual.length > 0 && (
                  <span className="subscription-totals-annual">
                    Yıllık ~{annual.map(([c, a]) => moneyRounded(a, c)).join(" + ")}
                  </span>
                )}
              </div>
            </div>

            {shares.length > 0 && (
              <div className="mobile-sub-shares">
                <div className="mobile-sub-share-track" role="img" aria-label="Pay dağılımı">
                  {shares.map(seg => (
                    <span
                      key={seg.id}
                      className="mobile-sub-share-segment"
                      style={{ width: `${Math.max(seg.exactPercent, 5)}%`, backgroundColor: seg.color }}
                    />
                  ))}
                </div>
                <div className="mobile-sub-share-legend">
                  {shares.map(seg => (
                    <span key={seg.id} className="mobile-sub-share-item">
                      <i className="mobile-sub-share-dot" style={{ backgroundColor: seg.color }} aria-hidden="true" />
                      <span>{seg.compactName} %{seg.percent}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {nextUpcoming && (
              <div className="mobile-sub-upcoming-line">
                <span className="mobile-sub-upcoming-label">Sıradaki:</span>
                <strong className="mobile-sub-upcoming-name">{nextUpcoming.name}</strong>
                <span className="mobile-sub-upcoming-meta">
                  {nextCountdown ? `${nextCountdown} (${paymentShortLabel(nextUpcoming)})` : paymentShortLabel(nextUpcoming)}
                </span>
              </div>
            )}
          </div>

          <div className="subscription-list">
            {visibleSubs.map(row => {
              const sub = row.data as Subscription;
              const days = daysUntilPayment(sub);
              const countdown = paymentCountdownLabel(sub);
              const shareColor = shares.find(seg => seg.id === sub.id)?.color;

              return (
                <article className={`subscription-row ${sub.status !== "active" ? "is-inactive-sub" : ""}`} key={row.id}>
                  <div className="mobile-sub-row-head">
                    <button className="mobile-task-open mobile-sub-ledger-open" type="button" onClick={() => onOpenSubscription(sub)}>
                      <SubscriptionLogo
                        name={sub.name}
                        website={sub.website}
                        icon={sub.icon}
                        className="mobile-sub-monogram"
                        fallbackColor={shareColor}
                      />
                      <h3 className="mobile-sub-title">{sub.name}</h3>
                    </button>
                    <div className="subscription-card-actions">
                      <ActionMenu label={sub.name + " işlemleri"}>
                        <button type="button" onClick={() => onOpenSubscription(sub)}>Düzenle</button>
                        <button type="button" onClick={() => toggleHideSub(row.id)}>Aboneliği Gizle</button>
                        <button
                          type="button"
                          className="danger-action"
                          disabled={busy}
                          onClick={() => setDeleteId(row.id)}
                        >
                          Kaydı sil
                        </button>
                      </ActionMenu>
                    </div>
                  </div>

                  <button className="mobile-task-open mobile-sub-ledger-meta" type="button" onClick={() => onOpenSubscription(sub)}>
                    <span className="mobile-sub-amount">
                      <strong>{money(sub.amount, sub.currency)}</strong>
                      <small>/{cycleLabel(sub)}</small>
                    </span>
                    {sub.status === "active" ? (
                      <span className={`subscription-badge status-active ${days !== null && days <= 7 ? "is-soon" : ""}`}>
                        {countdown ? `${countdown} · ${paymentLabel(sub)}` : paymentLabel(sub)}
                      </span>
                    ) : (
                      <span className={`subscription-badge status-${sub.status}`}>
                        {sub.status === "paused" ? "Duraklatıldı" : "İptal edildi"}
                      </span>
                    )}
                  </button>
                </article>
              );
            })}
            {visibleSubs.length === 0 && <p className="status" style={{ textAlign: "center", padding: "1.5rem" }}>Görünür abonelik yok.</p>}
          </div>

          {hiddenSubRows.length > 0 && (
            <div className="hidden-subs-container">
              <button
                type="button"
                className="text-action hidden-subs-toggle"
                onClick={() => setShowHiddenSubs(v => !v)}
              >
                {showHiddenSubs ? "Gizlenen abonelikleri kapat" : `Gizlenen abonelikler (${hiddenSubRows.length})`}
              </button>
              {showHiddenSubs && (
                <div className="subscription-list is-hidden-sub-list">
                  {hiddenSubRows.map(row => {
                    const sub = row.data as Subscription;
                    return (
                      <article className="subscription-row is-hidden-sub" key={row.id}>
                        <button className="mobile-task-open" type="button" onClick={() => onOpenSubscription(sub)}>
                          <h3>{sub.name} <small style={{ color: "var(--app-muted)" }}>(Gizli)</small></h3>
                          <p className="subscription-price">{money(sub.amount, sub.currency)}</p>
                        </button>
                        <button
                          type="button"
                          className="unhide-btn"
                          onClick={() => toggleHideSub(row.id)}
                        >
                          Görünür Yap
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
      {(() => {
        const pendingRow = deleteId ? allSubRows.find((r) => r.id === deleteId) : null;
        const pendingSub = pendingRow ? (pendingRow.data as Subscription) : null;
        return (
          <ConfirmDialog
            open={Boolean(pendingRow)}
            title="Aboneliği sil"
            itemName={pendingSub?.name}
            description="abonelik kaydı silinecek."
            busy={busy}
            onConfirm={() => {
              if (!pendingRow) return;
              setDeleteId(null);
              onDeleteSubscription(pendingRow);
            }}
            onCancel={() => setDeleteId(null)}
          />
        );
      })()}
    </section>
  );
}
