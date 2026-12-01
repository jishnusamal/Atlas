import type { AppError, ProjectSummary } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useApp } from "@/app/AppContext";
import {
  addRecentRepository,
  getRecentRepositories,
  setPendingRepository,
} from "@/lib/recent-repos";
import { useState } from "react";

export function Workspace() {
  const { setActiveView } = useApp();
  const [path, setPath] = useState("");
  const [result, setResult] = useState<ProjectSummary | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);

  const handlePick = async () => {
    setError(null);
    const picked = await bridge.pickDirectory();
    if (picked.ok) {
      setPath(picked.data ?? "");
    } else if (picked.error.code !== "not_desktop") {
      setError(picked.error);
    }
  };

  const handleAnalyze = async () => {
    const trimmed = path.trim();
    if (!trimmed) return;
    setError(null);
    setBusy(true);
    const analysed = await bridge.analyzeWorkspace(trimmed);
    setBusy(false);
    if (analysed.ok) {
      setResult(analysed.data);
      addRecentRepository(analysed.data.root, analysed.data.name);
      setPendingRepository(analysed.data.root);
      setActiveView("overview");
    } else {
      setError(analysed.error);
    }
  };

  const openInRepository = async () => {
    const trimmed = path.trim();
    if (!trimmed) return;
    setPendingRepository(trimmed);
    setActiveView("repository");
  };

  const recent = getRecentRepositories();

  return (
    <div className="workspace">
      <Panel title="Choose a folder">
        <div className="input-row">
          <input
            className="input"
            placeholder="Folder path&hellip;"
            value={path}
            onChange={(event) => setPath(event.currentTarget.value)}
            disabled={busy}
          />
          <button className="button button-outline" disabled={busy} onClick={handlePick}>
            Browse&hellip;
          </button>
          <button
            className="button button-primary"
            disabled={busy || !path.trim()}
            onClick={handleAnalyze}
          >
            {busy ? "Analysing&hellip;" : "Analyse"}
          </button>
          <button
            className="button button-outline"
            disabled={busy || !path.trim()}
            onClick={openInRepository}
          >
            Open in repository
          </button>
        </div>
        <p className="muted">
          Reads file metadata only. Hidden directories (starting with <code>.</code>),
          <code>node_modules</code>, <code>target</code>, <code>dist</code>, and similar build
          output are skipped.
        </p>
      </Panel>

      {error && <div className="alert alert-error">{error.message}</div>}

      {result && (
        <Panel title="Analysis result">
          <div className="metrics">
            <div className="metric">
              <div className="metric-value">{result.fileCount.toLocaleString()}</div>
              <div className="metric-label">Files</div>
            </div>
            <div className="metric">
              <div className="metric-value">{result.directoryCount.toLocaleString()}</div>
              <div className="metric-label">Directories</div>
            </div>
            <div className="metric">
              <div className="metric-value">{formatBytes(result.totalBytes)}</div>
              <div className="metric-label">Total size</div>
            </div>
            <div className="metric">
              <div className="metric-value">{result.durationMs} ms</div>
              <div className="metric-label">Duration</div>
            </div>
            {result.truncated && (
              <div className="metric metric-warn">
                <div className="metric-value">Limited</div>
                <div className="metric-label">Walk truncated</div>
              </div>
            )}
          </div>

          <div className="language-table">
            <table>
              <thead>
                <tr>
                  <th>Language</th>
                  <th>Files</th>
                  <th>Bytes</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {result.languages.map((language) => (
                  <tr key={language.language}>
                    <td>{language.language}</td>
                    <td>{language.files.toLocaleString()}</td>
                    <td>{formatBytes(language.bytes)}</td>
                    <td>
                      <div className="bar">
                        <div
                          className="bar-fill"
                          style={{ width: `${Math.round(language.share * 100)}%` }}
                        />
                      </div>
                      {(language.share * 100).toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {recent.length > 0 && (
        <Panel title="Recent repositories">
          <ul className="recent-list">
            {recent.map((repo) => (
              <li key={repo.path} className="recent-item">
                <span className="recent-name">{repo.name}</span>
                <span className="recent-path">{repo.path}</span>
                <button
                  className="button button-outline"
                  onClick={() => {
                    setPendingRepository(repo.path);
                    setActiveView("repository");
                  }}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}
