import { invoke } from "@tauri-apps/api/core";
import type { DeckAction, DeckCommand, DeckState } from "../shared/deck";
import { phoneRequest } from "./phoneClient";

let lastPushedHash = "";
let lastPushedAt = 0;

export async function getDesktopDeckState(): Promise<DeckState> {
  return invoke<DeckState>("deck_get_state");
}

export async function executeDesktopDeckCommand(
  action: DeckAction,
  value?: number | null,
): Promise<DeckState> {
  return invoke<DeckState>("deck_execute", {
    action,
    value: typeof value === "number" ? value : null,
  });
}

function stateSignature(state: DeckState): string {
  return JSON.stringify({
    volume: state.volume,
    muted: state.muted,
    nowPlaying: state.nowPlaying,
    shutdownAt: state.shutdownAt,
  });
}

const PRE_ACK_ACTIONS = new Set<DeckAction>(["sleep", "lock", "monitor_off", "shutdown_now"]);

export async function pollAndProcessDeck(): Promise<boolean> {
  const poll = await phoneRequest<{
    ok: boolean;
    deckActive: boolean;
    commands: DeckCommand[];
  }>("deck_poll");

  const commands = Array.isArray(poll.commands) ? poll.commands : [];
  const ackIds: string[] = [];
  let latestState: DeckState | null = null;

  for (const cmd of commands) {
    let preAcked = false;
    if (PRE_ACK_ACTIONS.has(cmd.action)) {
      const preState = latestState ?? (await getDesktopDeckState().catch(() => null));
      if (preState) {
        try {
          await phoneRequest("deck_state", { state: preState, ackIds: [cmd.id] });
          preAcked = true;
          lastPushedHash = stateSignature(preState);
          lastPushedAt = Date.now();
        } catch {
          // Will fall back to post-execution ack below
        }
      }
    }
    try {
      latestState = await executeDesktopDeckCommand(cmd.action, cmd.value ?? null);
    } catch (err) {
      console.warn("[ACKDeck Deck Command]", cmd.action, err);
    }
    if (!preAcked) {
      ackIds.push(cmd.id);
    }
  }

  if (ackIds.length > 0 || poll.deckActive) {
    if (!latestState) {
      latestState = await getDesktopDeckState().catch(() => null);
    }
    if (latestState) {
      const sig = stateSignature(latestState);
      const now = Date.now();
      if (ackIds.length > 0 || sig !== lastPushedHash || now - lastPushedAt > 8000) {
        await phoneRequest("deck_state", { state: latestState, ackIds });
        lastPushedHash = sig;
        lastPushedAt = now;
      }
    }
  }

  return Boolean(poll.deckActive);
}

export function resetDeckPushCache(): void {
  lastPushedHash = "";
  lastPushedAt = 0;
}
