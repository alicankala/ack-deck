const KEY = "ack-deck.session-history.v1";
export const messages = {
  denied: "Kalıcı depolama izni verilmedi.",
  storageError: "Kalıcı depolama izni sorgulanamadı.",
  backupError: "Oturum yedeği güncellenemedi.",
  recovered: "Oturum yerel yedekten kurtarıldı.",
  missing: "Önceki oturum ve yedeği bulunamadı.",
  readError: "Açılışta telefon kayıtları okunamadı.",
  revoked: "Cihaz yetkisi iki kez reddedildi.",
  authError: "Cihaz yetkisi doğrulanamadı.",
  syncError: "Eşitleme tamamlanamadı.",
  offline: "İnternet bağlantısı yok.",
  paired: "Telefon eşleştirildi.",
  updateError: "Uygulama güncellemesi denetlenemedi.",
  startupError: "Uygulama ekranı açılamadı.",
  fallback: "Önceki sürüm açıldı.",
  writeError: "Yerel değişiklik kaydedilemedi.",
} as const;
type Code = keyof typeof messages;
type Entry = { code: Code; time: number; count: number };
export function readDiagnostics(): Entry[] {
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(rows)) return [];
    return rows.filter(row => row && Object.hasOwn(messages, row.code) &&
      Number.isSafeInteger(row.time) && row.time > 0 && Number.isSafeInteger(row.count) && row.count > 0)
      .slice(0,20).map(({code,time,count}) => ({code,time,count}));
  } catch { return []; }
}
export function diagnostic(code: Code) {
  if (!Object.hasOwn(messages, code)) return;
  try {
    const rows = readDiagnostics();
    const time = Date.now();
    if (rows[0]?.code === code && time - rows[0].time < 60000) {
      rows[0].count++;
      rows[0].time = time;
    } else rows.unshift({code,time,count:1});
    localStorage.setItem(KEY,JSON.stringify(rows.slice(0,20)));
  } catch { /* Tanılama kaydı uygulamayı engellemez. */ }
}
