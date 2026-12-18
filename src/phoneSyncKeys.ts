export const PHONE_SYNC_KEY = "ack-deck.phone-sync.v1";
export const RESTORE_REVIEW_KEY = "ack-deck.phone-restore-review.v1";

export function emptyPhoneSync() {
  return { syncSchema: 7 as const, cursor: 0, base: {}, queue: [], conflicts: [], lastSync: 0 };
}
