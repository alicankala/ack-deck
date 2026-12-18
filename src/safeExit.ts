import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { flushConversationWrites } from "./conversationStore";
import { flushStorage } from "./unlimitedStorage";
import { restoreInProgress } from "./backupStore";

let closing = false;

export async function prepareExit() {
  if (closing) return;
  closing = true;
  try {
    if (restoreInProgress()) throw new Error("Geri yükleme sürüyor. İşlem bitince tekrar çıkın.");
    await flushConversationWrites();
    await flushStorage(window.localStorage);
    if (restoreInProgress()) throw new Error("Geri yükleme sürüyor. İşlem bitince tekrar çıkın.");
    await invoke("window_close", { flushed: true });
  } finally {
    closing = false;
  }
}

export async function registerSafeExit() {
  if (!isTauri()) return;
  await listen("ack-prepare-exit", () => {
    void prepareExit().catch(async error => {
      await invoke("show_main_window").catch(() => {});
      window.alert(error instanceof Error ? error.message : "Kayıtlar doğrulanamadı. Çıkış durduruldu.");
    });
  });
}
