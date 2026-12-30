import type { CloudRecord, Mutation } from "../../shared/phone";
import { MobileDormMenuCard } from "./MobileDormMenuCard";
import { MobilePrayerCard } from "./MobilePrayerCard";

type MobileRoutineViewProps = {
  records: CloudRecord[];
  onSaveMutation: (mutation: Mutation) => Promise<void>;
};

/** Mobile Routine tab: Altınkalem Dorm Menu on top, Prayer Times below. */
export function MobileRoutineView({
  records,
  onSaveMutation,
}: MobileRoutineViewProps) {
  return (
    <section className="mobile-routine-page" aria-label="Rutin">
      <div className="routine-daily-flow">
        <div className="routine-section routine-section-dorm">
          <MobileDormMenuCard />
        </div>

        <div className="routine-section routine-section-prayer">
          <MobilePrayerCard records={records} onSave={onSaveMutation} />
        </div>
      </div>
    </section>
  );
}
