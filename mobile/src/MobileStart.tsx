import { diagnostic } from "./mobileDiagnostics";
import { Component, useEffect, useState, type ReactNode } from "react";

export function MobileStart({ failed = false }: { failed?: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);
  return <main className="mobile-start" role="status">
    <strong>ACKDeck</strong>
    {failed ? "Uygulama açılamadı." : slow ? "Açılış beklenenden uzun sürdü." : "Açılıyor…"}
    {(failed || slow) && <button onClick={() => location.reload()}>Tekrar dene</button>}
    {(failed || slow) && !location.search.includes("previous=1") &&
      <a href="/?previous=1">Önceki sürümü dene</a>}
  </main>;
}

export class MobileBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { diagnostic("startupError"); }
  render() { return this.state.failed ? <MobileStart failed /> : this.props.children; }
}
