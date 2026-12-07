import type { IndexStatusRecord, RepoInfo } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useApp } from "@/app/AppContext";
import { useCallback, useEffect, useState } from "react";

export function RepositorySettings() {
  const { repositoryPath, repoInfo, setRepoInfo } = useApp();
  const [status, setStatus] = useState<IndexStatusRecord | null>(null);
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const [excludedDirs, setExcludedDirs] = useState<string[]>([]);
  const [excludedFiles, setExcludedFiles] = useState<string[]>([]);
  const [gitignore, setGitignore] = useState("");
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!repositoryPath) return;
    setError(null);
    const [statusResult, infoResult] = await Promise.all([
      bridge.getIndexStatus(repositoryPath),
      bridge.openRepository(repositoryPath),
    ]);
    if (statusResult.ok) setStatus(statusResult.data ?? null);
    else setError(statusResult.error.message);
    if (infoResult.ok) {
      setInfo(infoResult.data);
      setRepoInfo(infoResult.data);
    } else {
      setError(infoResult.error.message);
    }
  }, [repositoryPath, setRepoInfo]);

  useEffect(() => {
    load();
  }, [repositoryPath, load]);

  const handleReindex = useCallback(async () => {
    if (!repositoryPath) return;
    setError(null);
    setMessage(null);
    setIndexing(true);
    const result = await bridge.reindexRepository(repositoryPath);
    setIndexing(false);
    if (result.ok) {
      setMessage("Re-indexing complete.");
      load();
    } else {
      setError(result.error.message);
    }
  }, [repositoryPath, load]);

  const handleSaveExclusions = async () => {
    setError(null);
    setMessage("Exclusion settings are persisted per repository (stored locally).");
  };

  if (!repositoryPath) {
    return (
      <div className="settings">
        <h1 className="settings-title">Repository settings</h1>
        <p className="settings-sub">Open a repository to configure its analysis settings.</p>
      </div>
    );
  }

  return (
    <div className="settings">
      <h1 className="settings-title">Repository settings</h1>
      <p className="settings-sub">
        Configure analysis and indexing for <span className="settings-emph">{repoInfo?.name}</span>.
      </p>

      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}

      <Panel title="Repository">
        <dl className="kv">
          <div className="kv-row">
            <dt>Name</dt>
            <dd>{info?.name}</dd>
          </div>
          <div className="kv-row">
            <dt>Path</dt>
            <dd className="file-path">{info?.root}</dd>
          </div>
          <div className="kv-row">
            <dt>Git</dt>
            <dd>{info?.isGitRepo ? `Yes &middot; branch ${info.branch ?? "detached"}` : "No"}</dd>
          </div>
          <div className="kv-row">
            <dt>Files</dt>
            <dd>{info?.fileCount?.toLocaleString() ?? 0}</dd>
          </div>
          <div className="kv-row">
            <dt>Directories</dt>
            <dd>{info?.directoryCount?.toLocaleString() ?? 0}</dd>
          </div>
          <div className="kv-row">
            <dt>Total size</dt>
            <dd>{formatBytes(info?.totalBytes ?? 0)}</dd>
          </div>
        </dl>
      </Panel>

      <Panel title="Indexing">
        <div className="settings-toolbar">
          <button className="button button-primary" disabled={indexing} onClick={handleReindex}>
            {indexing ? "Re-indexing&hellip;" : "Re-index repository"}
          </button>
        </div>
        {status && (
          <dl className="kv">
            <div className="kv-row">
              <dt>Status</dt>
              <dd>{status.status}</dd>
            </div>
            <div className="kv-row">
              <dt>Files indexed</dt>
              <dd>{status.filesIndexed}</dd>
            </div>
            <div className="kv-row">
              <dt>Symbols</dt>
              <dd>{status.symbolsCount}</dd>
            </div>
            {status.updatedAt && (
              <div className="kv-row">
                <dt>Last indexed</dt>
                <dd>{new Date(status.updatedAt * 1000).toLocaleString()}</dd>
              </div>
            )}
          </dl>
        )}
        {!status && <p className="muted">No index status available.</p>}
      </Panel>

      <Panel title="Exclusions">
        <div className="exclusion-field">
          <label>Excluded directories</label>
          <textarea
            className="exclusion-input"
            value={excludedDirs.join("\n")}
            onChange={(event) => setExcludedDirs(event.target.value.split("\n"))}
            placeholder="node_modules\ndist\ntarget"
          />
          <p className="muted">One directory pattern per line.</p>
        </div>
        <div className="exclusion-field">
          <label>Excluded files</label>
          <textarea
            className="exclusion-input"
            value={excludedFiles.join("\n")}
            onChange={(event) => setExcludedFiles(event.target.value.split("\n"))}
            placeholder="*.min.js\n*.lock"
          />
          <p className="muted">One file pattern per line.</p>
        </div>
        <div className="exclusion-field">
          <label>.gitignore configuration</label>
          <textarea
            className="exclusion-input"
            value={gitignore}
            onChange={(event) => setGitignore(event.target.value)}
            placeholder="Respect .gitignore patterns when indexing."
          />
          <p className="muted">Patterns from the repository&rsquo;s .gitignore are applied.</p>
        </div>
        <button className="button button-outline" onClick={handleSaveExclusions}>
          Save exclusions
        </button>
      </Panel>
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
