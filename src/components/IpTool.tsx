import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

type LocalIpInfo = {
  localIpv4: string | null;
  adapterName: string | null;
  gateway: string | null;
  internetConnected: boolean;
};

type ListeningPort = {
  port: number;
  pid: number;
  processName: string;
  address: string;
};

export function IpTool() {
  const [local, setLocal] = useState<LocalIpInfo | null>(null);
  const [publicIp, setPublicIp] = useState<string | null>(null);
  const [ports, setPorts] = useState<ListeningPort[]>([]);
  const [localLoading, setLocalLoading] = useState(true);
  const [publicLoading, setPublicLoading] = useState(true);
  const [portsLoading, setPortsLoading] = useState(true);
  const [killingPid, setKillingPid] = useState<number | null>(null);
  const [portError, setPortError] = useState("");
  const [copiedIp, setCopiedIp] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    invoke<LocalIpInfo>("local_ip_info")
      .then((value) => { if (active) setLocal(value); })
      .catch(() => { if (active) setLocal(null); })
      .finally(() => { if (active) setLocalLoading(false); });
    invoke<string | null>("public_ip_info")
      .then((value) => { if (active) setPublicIp(value); })
      .catch(() => { if (active) setPublicIp(null); })
      .finally(() => { if (active) setPublicLoading(false); });
    invoke<ListeningPort[]>("list_listening_ports")
      .then((value) => { if (active) setPorts(Array.isArray(value) ? value : []); })
      .catch(() => { if (active) setPorts([]); })
      .finally(() => { if (active) setPortsLoading(false); });
    return () => { active = false; };
  }, [revision]);

  function refresh() {
    setLocalLoading(true);
    setPublicLoading(true);
    setPortsLoading(true);
    setPortError("");
    setRevision((value) => value + 1);
  }

  async function copyPublicIp() {
    if (!publicIp) return;
    try {
      await navigator.clipboard.writeText(publicIp);
      setCopiedIp(true);
      window.setTimeout(() => setCopiedIp(false), 1800);
    } catch {}
  }

  async function openPort(port: number) {
    try {
      await openUrl(`http://localhost:${port}`);
    } catch {
      setPortError(`localhost:${port} tarayıcıda açılamadı.`);
    }
  }

  async function killPort(item: ListeningPort) {
    if (killingPid !== null) return;
    if (!window.confirm(`PID ${item.pid} ve alt süreçleri zorla durdurulsun mu? Kaydedilmemiş değişiklikler kaybolabilir.`)) return;
    setKillingPid(item.pid);
    setPortError("");
    try {
      await invoke("kill_port_process", { pid: item.pid });
      setPorts((prev) => prev.filter((p) => p.pid !== item.pid));
    } catch (err) {
      setPortError(typeof err === "string" ? err : "Süreç durdurulamadı.");
    } finally {
      setKillingPid(null);
    }
  }

  const busy = localLoading || publicLoading || portsLoading;
  const value = (entry: string | null | undefined, loading: boolean) =>
    loading ? "Yükleniyor..." : entry || "Alınamadı";

  return (
    <div className="ip-page network-tool-page">
      <header className="network-tool-header">
        <div>
          <h1>Ağ</h1>
          <p>Yerel ağ, genel IP ve açık localhost portları.</p>
        </div>
        <button
          className="network-refresh-btn"
          type="button"
          onClick={refresh}
          disabled={busy}
          title="Ağ ve port bilgilerini yenile"
        >
          <span className={busy ? "is-spinning" : ""} aria-hidden="true">↻</span>
          <span>Yenile</span>
        </button>
      </header>

      <div className="network-ip-grid">
        <section className="network-card surface">
          <h2>Yerel Ağ</h2>
          <dl className="network-dl">
            <div><dt>Yerel IPv4</dt><dd>{value(local?.localIpv4, localLoading)}</dd></div>
            <div><dt>Aktif adaptör</dt><dd>{value(local?.adapterName, localLoading)}</dd></div>
            <div><dt>Ağ geçidi</dt><dd>{value(local?.gateway, localLoading)}</dd></div>
            <div>
              <dt>Durum</dt>
              <dd className={local?.internetConnected ? "is-online" : ""}>
                {localLoading ? "Yükleniyor..." : local ? (local.internetConnected ? "Bağlı" : "Bağlantı Yok") : "Alınamadı"}
              </dd>
            </div>
          </dl>
        </section>

        <section className="network-card surface network-public-card">
          <div className="network-public-top">
            <h2>Genel IP</h2>
            {publicIp && !publicLoading && (
              <button
                type="button"
                className="network-copy-btn"
                onClick={() => void copyPublicIp()}
              >
                {copiedIp ? "Kopyalandı ✓" : "Kopyala"}
              </button>
            )}
          </div>
          <strong className="network-public-value">{value(publicIp, publicLoading)}</strong>
          <p className="network-public-note">
            Yalnızca bu sekme açıldığında veya Yenile'ye bastığında ipify üzerinden sorgulanır.
          </p>
        </section>
      </div>

      <section className="network-ports-card surface" aria-label="Açık yerel portlar">
        <div className="network-ports-head">
          <h2>Açık Portlar</h2>
          <span className="projects-count-pill">{ports.length} aktif</span>
        </div>

        {portError && <p className="network-port-error" role="alert">{portError}</p>}

        {portsLoading && ports.length === 0 ? (
          <p className="network-port-empty">Portlar taranıyor...</p>
        ) : ports.length === 0 ? (
          <p className="network-port-empty">Şu an dinleyen yerel geliştirici portu yok.</p>
        ) : (
          <div className="network-port-list">
            {ports.map((item) => (
              <div key={`${item.port}-${item.pid}`} className="network-port-row">
                <span className="network-port-badge">:{item.port}</span>
                <span className="network-port-proc" title={`PID ${item.pid}`}>
                  {item.processName}
                  <small>PID {item.pid}</small>
                </span>
                <div className="network-port-actions">
                  <button
                    type="button"
                    className="network-port-btn"
                    onClick={() => void openPort(item.port)}
                  >
                    Aç
                  </button>
                  <button
                    type="button"
                    className="network-port-btn is-danger"
                    disabled={killingPid === item.pid}
                    onClick={() => void killPort(item)}
                  >
                    {killingPid === item.pid ? "..." : "Durdur"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
