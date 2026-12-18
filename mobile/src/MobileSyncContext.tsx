import { createContext, useContext, type Dispatch, type SetStateAction } from "react";
import type { Mutation } from "../../shared/phone";
import type { MobileInboxItem } from "./MobileSendView";
import type { MobileState } from "./store";

export type MobileSyncContextValue = {
  state: MobileState;
  online: boolean;
  busy: boolean;
  error: string;
  sending: boolean;
  inboxLoaded: boolean;
  inbox: MobileInboxItem[];
  setInbox: Dispatch<SetStateAction<MobileInboxItem[]>>;
  name: string;
  setName: (name: string) => void;
  push: boolean;
  setPush: (push: boolean) => void;
  studyReminders: { id: string; leadMinutes: number | null }[];
  commit: (next: MobileState) => Promise<void>;
  refresh: () => Promise<void>;
  saveMutation: (mutation: Mutation) => Promise<void>;
  updateStudyReminder: (programId: string, leadMinutes: number | null) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
};

const MobileSyncContext = createContext<MobileSyncContextValue | null>(null);

export const MobileSyncProvider = MobileSyncContext.Provider;

export function useMobileSyncContext(): MobileSyncContextValue {
  const ctx = useContext(MobileSyncContext);
  if (!ctx) {
    throw new Error("useMobileSyncContext must be used inside MobileSyncProvider");
  }
  return ctx;
}
