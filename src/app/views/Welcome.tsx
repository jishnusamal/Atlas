import type { RepoInfo } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import {
  addRecentRepository,
  getRecentRepositories,
  removeRecentRepository,
} from "@/lib/recent-repos";
import { useApp } from "@/app/AppContext";
import { Panel } from "@/components/Panel";
import { useCallback, useEffect, useRef, useState } from "react";

export function Welcome() {
  const { setRepositoryPath, setRepoInfo, setActiveView, repositoryPath } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<{ path: string; name: string; opened_at: number }[]>([]);
  const dropRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const loadRecent = useCallback(() => {
    setRecent(getRecentRepositories());
  }, []);

  useEffect(() => {
    loadRecent();
    // Drag-and-drop a repository folder onto the welcome surface.
    const el = dropRef.current;
    if (!el) return;
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      setDragOver(true);
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      setDragOver(true);
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
    };
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const dataTransfer = e.dataTransfer;
      if (!dataTransfer) return;
      const item = dataTransfer.items[0];
      if (!item || item.kind !== "file" || !item.webkitGetAsEntry) return;
      const entry = item.webkitGetAsEntry();
      if (!entry || !entry.isDirectory) return;
      const fullPath = (entry as any).fullPath || entry.fullPath;
      await openAndSwitch(fullPath);
    };
    el.addEventListener("dragenter", onDragEnter);
    el.addEventListener("dragover", onDragOver);
    el.addEventListener("dragleave", onDragLeave);
    el.addEventListener("drop", onDrop);
    return () => {
      el.removeEventListener("dragenter", onDragEnter);
      el.removeEventListener("dragover", onDragOver);
      el.removeEventListener("dragleave", onDragLeave);
      el.removeEventListener("drop", onDrop);
    };
  }, [loadRecent]);

  const handlePick = async () => {
    setError(null);
    const picked = await bridge.pickDirectory();
    if (!picked.ok) {
      if (picked.error.code !== "not_desktop") setError(picked.error.message);
      return;
    }
    if (picked.data) await openAndSwitch(picked.data);
  };

  const openAndSwitch = async (repoPath: string) => {
    setError(null);
    setBusy(true);
    try {
      const opened = await bridge.openRepository(repoPath);
      if (!opened.ok) {
        setError(opened.error.message);
        return;
      }
      const info = opened.data as RepoInfo;
      addRecentRepository(info.root, info.name);
      setRecent(getRecentRepositories());
      setRepositoryPath(info.root);
      setRepoInfo(info);
      setActiveView("overview");
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async () => {
    setError(null);
    const picked = await bridge.pickDirectory();
    if (!picked.ok) {
      if (picked.error.code !== "not_desktop") setError(picked.error.message);
      return;
    }
    if (!picked.data) return;
    setBusy(true);
    try {
      const analysed = await bridge.analyzeWorkspace(picked.data);
      if (!analysed.ok) {
        setError(analysed.error.message);
        return;
      }
      addRecentRepository(analysed.data.root, analysed.data.name);
      setRecent(getRecentRepositories());
      setRepositoryPath(analysed.data.root);
      setRepoInfo({
        root: analysed.data.root,
        name: analysed.data.name,
        isGitRepo: false,
        branch: null,
        fileCount: analysed.data.fileCount,
        directoryCount: analysed.data.directoryCount,
        totalBytes: analysed.data.totalBytes,
      });
      setActiveView("overview");
    } finally {
      setBusy(false);
    }
  };

  const handleOpenRecent = (repoPath: string) => {
    setError(null);
    setBusy(true);
    openAndSwitch(repoPath).finally(() => setBusy(false));
  };

  const handleRemoveRecent = (repoPath: string) => {
    removeRecentRepository(repoPath);
    setRecent(getRecentRepositories());
  };

  const header = repositoryPath ? (
    <div className="welcome-header">
      <h1 className="welcome-title">Repository already open</h1>
      <p className="welcome-sub">{repositoryPath}</p>
    </div>
  ) : (
    <div className="welcome-header">
      <div className="welcome-mark">A</div>
      <h1 className="welcome-title">Codebase Studio</h1>
      <p className="welcome-sub">
        Open a local repository to explore its structure, symbols, and architecture.
      </p>
    </div>
  );

  return (
    <div className="welcome" ref={dropRef}>
      {header}
      <Panel title="Open a repository">
        <div className="welcome-actions">
          <button className="button button-primary" onClick={handlePick} disabled={busy}>
            {busy ? "Opening&hellip;" : "Open repository&hellip;"}
          </button>
          <button className="button button-outline" onClick={handleAdd} disabled={busy}>
            {busy ? "Adding&hellip;" : "Add repository&hellip;"}
          </button>
        </div>
        <p className="welcome-hint">Or drag a repository folder onto this window.</p>
        {dragOver && (
          <div className="welcome-drop-hint">Drop a repository folder here to open it.</div>
        )}
      </Panel>

      {error && <div className="alert alert-error">{error}</div>}

      <Panel title="Recently opened">
        <div className="welcome-recent">
          {recent.length === 0 ? (
            <p className="muted welcome-empty">No recently opened repositories.</p>
          ) : (
            <ul className="welcome-recent-list">
              {recent.map((repo) => (
                <li key={repo.path} className="welcome-recent-item">
                  <button
                    className="welcome-recent-link"
                    onClick={() => handleOpenRecent(repo.path)}
                    disabled={busy}
                  >
                    <div className="welcome-recent-name">{repo.name}</div>
                    <div className="welcome-recent-path" title={repo.path}>
                      {repo.path}
                    </div>
                  </button>
                  <button
                    className="button button-outline size-small"
                    onClick={() => handleRemoveRecent(repo.path)}
                    title="Remove"
                    aria-label={`Remove ${repo.name}`}
                  >
                    &times;
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      {!repositoryPath && (
        <div className="welcome-note">
          <p className="muted">
            Codebase Studio is local-first. Repository analysis runs entirely on your machine and no
            cloud account is required.
          </p>
        </div>
      )}
    </div>
  );
}
