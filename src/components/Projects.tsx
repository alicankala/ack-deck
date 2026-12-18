import type { NavigationTarget, ProjectTool } from "../navigation";
import { moveBy } from "../../shared/reorder";
import { EditorDialog } from "./EditorDialog";
import { ActionMenu } from "../../shared/ActionMenu";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { useEffect, useRef, useState, lazy, Suspense, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";

import type { Project } from "../projectStore";
import { Icon } from "./Icon";
import { recordRecent } from "../recentStore";
import "../styles/atelier-tools.css";

const FileConverter = lazy(() => import("./FileConverter").then(m => ({ default: m.FileConverter })));
const SpeedTest = lazy(() => import("./SpeedTest").then(m => ({ default: m.SpeedTest })));
const IpTool = lazy(() => import("./IpTool").then(m => ({ default: m.IpTool })));

type Editor = { id: string | null; name: string; description: string; folderPath: string };
type ViewMode = "split" | "projects" | "tools";
type Props = { projects: Project[]; onChange: (projects: Project[]) => boolean; fullPage?: boolean; initialId?: string; initialTool?: ProjectTool; workspaceId?: string; onNavigate?: (target: NavigationTarget)=>void; onAskAi?: (text:string)=>void };
const emptyEditor: Editor = { id: null, name: "", description: "", folderPath: "" };
const safeErrors = new Set(["Klasör bulunamadı.", "Klasör açılamadı.", "VS Code bulunamadı veya açılamadı."]);

function formatDisplayPath(path?: string): string {
  if (!path) return "";
  if (path.startsWith("\\\\?\\UNC\\")) return "\\\\" + path.slice(8);
  if (path.startsWith("\\\\?\\")) return path.slice(4);
  return path;
}

export function Projects({ projects, onChange, fullPage = false, initialId, initialTool }: Props) {
  useEffect(() => { if (initialId) document.getElementById("project-" + initialId)?.scrollIntoView({ block: "center" }); }, [initialId]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [toolTab, setToolTab] = useState<ProjectTool>(initialTool || "speed");
  useEffect(() => { if (initialTool) setToolTab(initialTool); }, [initialTool]);
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const leftGridRef = useRef<HTMLDivElement>(null);
  const [syncedToolsMinHeight, setSyncedToolsMinHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!fullPage || viewMode !== "split") {
      setSyncedToolsMinHeight(null);
      return;
    }
    const el = leftGridRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      setSyncedToolsMinHeight(h > 0 ? h : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fullPage, viewMode, projects.length]);

  function startEdit(project?: Project) {
    setMessage("");
    setDeleteId(null);
    setEditor(project ? { ...project } : { ...emptyEditor });
  }

  async function chooseFolder() {
    if (!editor) return;
    setBusy(true);
    setMessage("");
    try {
      const picked = await invoke<{target:string} | null>("choose_launch_target", {kind:"folder"});
      const chosen = picked?.target;
      if (typeof chosen === "string") setEditor((current) => current ? { ...current, folderPath: chosen } : current);
    } catch {
      setMessage("Klasör seçme penceresi açılamadı.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const name = editor.name.trim();
    if (!name) return;
    const project: Project = {
      ...(editor.id ? projects.find(p=>p.id===editor.id) : {}), id: editor.id ?? crypto.randomUUID(), name,
      description: editor.description.trim(), folderPath: editor.folderPath,
    };
    if (!onChange(editor.id
      ? projects.map((item) => item.id === editor.id ? project : item)
      : [...projects, project])) return;
    setEditor(null);
    setMessage("");
  }

  async function launch(project: Project, command: "open_project_folder" | "open_project_in_vscode") {
    if (!project.folderPath || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await invoke(command, { path: project.folderPath });
      recordRecent("projects", project.id, command === "open_project_in_vscode" ? "vscode" : "folder");
    } catch (error) {
      setMessage(typeof error === "string" && safeErrors.has(error) ? error : "İşlem tamamlanamadı.");
    } finally {
      setBusy(false);
    }
  }

  function remove(id: string) {
    if (!onChange(projects.filter((project) => project.id !== id))) return;
    setDeleteId(null);
    setMessage("");
  }

  return <section className={fullPage ? "projects-page" : "section projects-section"} aria-labelledby="projects-heading">
    {!fullPage && (
      <div className="section-heading"><div><span className="eyebrow">ÜZERİNDE ÇALIŞTIKLARIN</span><h2 id="projects-heading">Projeler</h2></div><span className="section-meta">{projects.length} PROJE</span></div>
    )}
    {message && <div className="project-feedback" role="alert">{message}</div>}
    {editor && <EditorDialog title={editor.id ? "Projeyi düzenle" : "Yeni proje"} onClose={() => setEditor(null)} busy={busy} error={message}><form className="project-editor surface" onSubmit={save} onKeyDown={(event) => { if (event.key === "Escape" && !busy) { event.preventDefault(); setEditor(null); } }}>

      <label htmlFor="project-name">Proje adı</label>
      <input id="project-name" autoFocus value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })} maxLength={80} required />
      <label htmlFor="project-description">Kısa açıklama</label>
      <textarea id="project-description" value={editor.description} onChange={(event) => setEditor({ ...editor, description: event.target.value })} maxLength={240} rows={2} />
      <label htmlFor="project-folder">Yerel klasör</label>
      <div className="project-folder-row"><input id="project-folder" value={formatDisplayPath(editor.folderPath)} placeholder="Klasör seçilmedi" readOnly /><button className="button button-secondary" type="button" onClick={chooseFolder} disabled={busy}>Klasör Seç</button>{editor.folderPath && <button className="button button-secondary" type="button" onClick={() => setEditor({ ...editor, folderPath: "" })}>Kaldır</button>}</div>
      <div className="project-editor-actions"><button className="button button-primary" type="submit" disabled={!editor.name.trim() || busy}>Kaydet</button><button className="button button-secondary" type="button" onClick={() => setEditor(null)}>Vazgeç</button></div>
    </form></EditorDialog>}
    {fullPage ? (
      <div className="projects-container">
        <header className="projects-page-header">
          <div>
            <h1 id="projects-heading">Atölye</h1>
            <p className="projects-page-sub">Klasörlerini yönet, VS Code ile aç ve günlük araçları tek yerden kullan.</p>
          </div>
        </header>

        <div className={`projects-split-layout ${viewMode === "tools" ? "view-tools-only" : viewMode === "projects" ? "view-projects-only" : ""}`}>
          <div className="projects-split-left">
            <div className="projects-column-heading">
              <h2>Projeler</h2>
              <div className="projects-column-controls">
                <button type="button" className="button button-primary projects-new-btn projects-new-btn-compact" onClick={() => startEdit()}>
                  <Icon name="plus" size={14} /> Yeni Proje
                </button>
                <button
                  type="button"
                  className={`projects-expand-btn ${viewMode === "projects" ? "is-active" : ""}`}
                  onClick={() => setViewMode(viewMode === "projects" ? "split" : "projects")}
                  title={viewMode === "projects" ? "İkili görünüme dön" : "Projeleri tam ekran aç"}
                  aria-label={viewMode === "projects" ? "İkili görünüme dön" : "Projeleri tam ekran aç"}
                >
                  {viewMode === "projects" ? (
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 2v4H2M10 14v-4h4M14 6h-4V2M2 10h4v4" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M10 2h4v4M6 14H2v-4M14 2l-4.5 4.5M2 14l4.5-4.5" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
            <div className="project-grid" ref={leftGridRef}>
              {projects.map((project, index) => <article id={"project-" + project.id} className={"project-card surface " + (initialId === project.id ? "record-highlight" : "")} key={project.id}>
                <div className="project-top"><span className="project-avatar">{project.name.trim().charAt(0).toLocaleUpperCase("tr-TR") || "P"}</span><span className="project-number">{String(index + 1).padStart(2, "0")} / {String(projects.length).padStart(2, "0")}</span></div>
                <div className="project-info"><h3>{project.name}</h3>{project.nextStep&&<p className="project-next-step">→ {project.nextStep}</p>}<p>{project.description || "Açıklama yok"}</p><span className="project-path" title={formatDisplayPath(project.folderPath)}>{formatDisplayPath(project.folderPath) || "Klasör bağlanmadı"}</span></div>
                <div className="project-actions"><button type="button" aria-label={project.name + " klasörünü aç"} onClick={() => launch(project, "open_project_folder")} disabled={!project.folderPath || busy}>Klasörü Aç</button><button type="button" aria-label={project.name + " projesini VS Code'da aç"} onClick={() => launch(project, "open_project_in_vscode")} disabled={!project.folderPath || busy}>VS Code'da Aç</button><ActionMenu label={project.name+" işlemleri"}><button type="button" disabled={index===0||busy} onClick={()=>onChange(moveBy(projects,project.id,-1))}>Öne taşı</button><button type="button" disabled={index===projects.length-1||busy} onClick={()=>onChange(moveBy(projects,project.id,1))}>Arkaya taşı</button><button type="button" aria-label={project.name + " projesini düzenle"} onClick={() => startEdit(project)}>Düzenle</button><button className="project-delete" type="button" aria-label={project.name + " projesini sil"} onClick={() => setDeleteId(project.id)}>Sil</button></ActionMenu></div>
              </article>)}
            </div>
          </div>

          <div className="projects-split-right">
            <div className="projects-column-heading">
              <h2>Araçlar</h2>
              <div className="projects-column-controls">
                <div className="projects-tools-pills projects-tools-pills-inline" role="tablist" aria-label="Araç seçimi">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={toolTab === "speed"}
                    className={`projects-view-pill ${toolTab === "speed" ? "active" : ""}`}
                    onClick={() => setToolTab("speed")}
                  >
                    ⚡ Hız Testi
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={toolTab === "ip"}
                    className={`projects-view-pill ${toolTab === "ip" ? "active" : ""}`}
                    onClick={() => setToolTab("ip")}
                  >
                    🌐 Ağ
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={toolTab === "converter"}
                    className={`projects-view-pill ${toolTab === "converter" ? "active" : ""}`}
                    onClick={() => setToolTab("converter")}
                  >
                    📑 Çevirici
                  </button>
                </div>
                <button
                  type="button"
                  className={`projects-expand-btn ${viewMode === "tools" ? "is-active" : ""}`}
                  onClick={() => setViewMode(viewMode === "tools" ? "split" : "tools")}
                  title={viewMode === "tools" ? "İkili görünüme dön" : "Araçları tam ekran aç"}
                  aria-label={viewMode === "tools" ? "İkili görünüme dön" : "Araçları tam ekran aç"}
                >
                  {viewMode === "tools" ? (
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 2v4H2M10 14v-4h4M14 6h-4V2M2 10h4v4" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M10 2h4v4M6 14H2v-4M14 2l-4.5 4.5M2 14l4.5-4.5" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            <section
              className="project-embedded-tools surface"
              aria-label="Araçlar"
              style={viewMode === "split" && syncedToolsMinHeight ? { minHeight: `${syncedToolsMinHeight}px` } : undefined}
            >
              <div className="project-tool-content">
                <Suspense fallback={<div className="tool-skeleton" style={{ padding: "2.5rem", textAlign: "center", color: "var(--app-secondary)" }}>Araç hazırlanıyor...</div>}>
                  {toolTab === "speed" && <SpeedTest />}
                  {toolTab === "ip" && <IpTool />}
                  {toolTab === "converter" && <FileConverter />}
                </Suspense>
              </div>
            </section>
          </div>
        </div>
      </div>
    ) : (
      <>
        <div className="project-grid">
          {projects.map((project, index) => <article id={"project-" + project.id} className={"project-card surface " + (initialId === project.id ? "record-highlight" : "")} key={project.id}>
            <div className="project-top"><span className="project-avatar">{project.name.trim().charAt(0).toLocaleUpperCase("tr-TR") || "P"}</span><span className="project-number">{String(index + 1).padStart(2, "0")} / {String(projects.length).padStart(2, "0")}</span></div>
            <div className="project-info"><h3>{project.name}</h3>{project.nextStep&&<p className="project-next-step">→ {project.nextStep}</p>}<p>{project.description || "Açıklama yok"}</p><span className="project-path" title={formatDisplayPath(project.folderPath)}>{formatDisplayPath(project.folderPath) || "Klasör bağlanmadı"}</span></div>
            <div className="project-actions"><button type="button" aria-label={project.name + " klasörünü aç"} onClick={() => launch(project, "open_project_folder")} disabled={!project.folderPath || busy}>Klasörü Aç</button><button type="button" aria-label={project.name + " projesini VS Code'da aç"} onClick={() => launch(project, "open_project_in_vscode")} disabled={!project.folderPath || busy}>VS Code'da Aç</button><ActionMenu label={project.name+" işlemleri"}><button type="button" disabled={index===0||busy} onClick={()=>onChange(moveBy(projects,project.id,-1))}>Öne taşı</button><button type="button" disabled={index===projects.length-1||busy} onClick={()=>onChange(moveBy(projects,project.id,1))}>Arkaya taşı</button><button type="button" aria-label={project.name + " projesini düzenle"} onClick={() => startEdit(project)}>Düzenle</button><button className="project-delete" type="button" aria-label={project.name + " projesini sil"} onClick={() => setDeleteId(project.id)}>Sil</button></ActionMenu></div>
          </article>)}
          <button className="project-add" type="button" onClick={() => startEdit()}><span className="add-icon"><Icon name="plus" size={22} /></span><strong>+ Proje</strong><span>Yeni bir proje ekle</span></button>
        </div>
      </>
    )}
    {(() => {
      const pendingProject = deleteId ? projects.find((p) => p.id === deleteId) : null;
      return (
        <ConfirmDialog
          open={Boolean(pendingProject)}
          title="Projeyi sil"
          itemName={pendingProject?.name}
          description="ACKDeck listesinden kaldırılacak. Bilgisayarındaki klasör ve dosyalar silinmez. İstediğinde Son Silinenler'den geri alabilirsin."
          onConfirm={() => {
            if (pendingProject) remove(pendingProject.id);
          }}
          onCancel={() => setDeleteId(null)}
        />
      );
    })()}
  </section>;
}
