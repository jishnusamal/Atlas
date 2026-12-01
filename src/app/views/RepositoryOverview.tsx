import type { RepositoryOverviewDto } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { RepoTree } from "@/components/RepoTree";
import { takePendingRepository } from "@/lib/recent-repos";
import { useApp } from "@/app/AppContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export function RepositoryOverview() {
  const { setSelectedLocation, setActiveView } = useApp();
  const [repoPath, setRepoPath] = useState("");
  const [data, setData] = useState<RepositoryOverviewDto | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [indexing, setIndexing] = useState(false);
  const mountedRef = useRef(true);

  const loadOverview = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    const result = await bridge.getRepositoryOverview(repoPath);
    if (!mountedRef.current) return;
    setData(result.ok ? result.data : null);
    if (!result.ok) setError(result.error);
  }, [repoPath]);

  const handleIndex = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.indexRepository(repoPath);
    setIndexing(false);
    if (!mountedRef.current) return;
    if (result.ok) {
      loadOverview();
    } else {
      setError(result.error);
    }
  }, [repoPath, loadOverview]);

  const handleReanalyse = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.indexRepository(repoPath);
    setIndexing(false);
    if (!mountedRef.current) return;
    if (result.ok) {
      loadOverview();
    } else {
      setError(result.error);
    }
  }, [repoPath, loadOverview]);

  const handleCancel = useCallback(async () => {
    await bridge.cancelIndexing();
    setIndexing(false);
  }, []);

  const handleOpenFile = useCallback(
    (relativePath: string) => {
      setSelectedLocation({ repositoryPath: repoPath, relativePath, line: 1 });
      setActiveView("repository");
    },
    [repoPath, setSelectedLocation, setActiveView],
  );

  useEffect(() => {
    mountedRef.current = true;
    const pending = takePendingRepository();
    if (pending) setRepoPath(pending);
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!repoPath) return;
    loadOverview();
  }, [repoPath, loadOverview]);

  const totalFiles = data?.repo.file_count ?? 0;
  const totalDirectories = data?.repo.directory_count ?? 0;
  const totalSymbols = data?.total_symbols ?? 0;
  const totalDeps = data?.dependency_stats.total ?? 0;
  const cycleCount = data?.dependency_stats.cycle_count ?? 0;
  const indexed = data?.index_status?.status === "complete";
  const indexStatus = data?.index_status?.status ?? "not_indexed";

  const languageStats = useMemo(() => {
    const totalFilesF = Math.max(totalFiles, 1);
    return data?.languages.map((lang) => ({
      ...lang,
      percent: Math.round((lang.files / totalFilesF) * 100 * 10) / 10,
    }));
  }, [data?.languages, totalFiles]);

  const topLanguages = useMemo(() => {
    return (languageStats ?? []).slice(0, 8);
  }, [languageStats]);

  if (!repoPath) {
    return (
      <div className="overview">
        <h1 className="overview-title">Repository Overview</h1>
        <p className="overview-sub">
          Analyse a repository to see its structure, symbols, and dependencies.
        </p>
        <Panel title="Index a repository">
          <p className="muted">
            Choose a folder in Explore Workspace and run Analyse to populate this overview.
          </p>
        </Panel>
      </div>
    );
  }

  if (!indexed && !indexing && !data) {
    return (
      <div className="overview">
        <h1 className="overview-title">Repository Overview</h1>
        <Panel title="Index a repository">
          <div className="overview-toolbar">
            <input
              className="overview-input"
              placeholder="Repository root path"
              value={repoPath}
              onChange={(event) => setRepoPath(event.currentTarget.value)}
            />
            <button className="button" disabled={indexing || !repoPath} onClick={handleIndex}>
              {indexing ? "Indexing&hellip;" : "Index"}
            </button>
            {indexing && (
              <button className="button button-secondary" onClick={handleCancel}>
                Cancel
              </button>
            )}
          </div>
          <p className="muted">No index yet for this repository. Index it to build the overview.</p>
        </Panel>
      </div>
    );
  }

  if (error) {
    return (
      <div className="overview">
        <h1 className="overview-title">Repository Overview</h1>
        <div className="alert alert-error">{error.message}</div>
      </div>
    );
  }

  const repo = data!.repo;
  const status = data!.index_status;

  return (
    <div className="overview">
      {/* A. Repository header */}
      <div className="overview-header">
        <div className="overview-header-meta">
          <h1 className="overview-title">{repo.name}</h1>
          <div className="overview-path">{repo.root}</div>
          <div className="overview-badges">
            {repo.is_git_repo && (
              <span className="badge">{repo.branch ? `Git &middot; ${repo.branch}` : "Git"}</span>
            )}
            {!repo.is_git_repo && <span className="badge">Not a Git repository</span>}
            <span className={`badge badge-status ${indexed ? "badge-ok" : "badge-warn"}`}>
              {indexStatus}
            </span>
          </div>
        </div>
        <div className="overview-header-actions">
          <button className="button button-primary" disabled={indexing} onClick={handleReanalyse}>
            {indexing ? "Reanalysing&hellip;" : "Reanalyse"}
          </button>
          {indexing && (
            <button className="button button-secondary" onClick={handleCancel}>
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* B. Repository metrics */}
      <Panel title="Metrics">
        <div className="overview-metrics">
          <div className="metric">
            <div className="metric-value">{totalFiles.toLocaleString()}</div>
            <div className="metric-label">Files</div>
          </div>
          <div className="metric">
            <div className="metric-value">{totalDirectories.toLocaleString()}</div>
            <div className="metric-label">Directories</div>
          </div>
          <div className="metric">
            <div className="metric-value">{totalSymbols.toLocaleString()}</div>
            <div className="metric-label">Symbols</div>
          </div>
          <div className="metric">
            <div className="metric-value">{totalDeps.toLocaleString()}</div>
            <div className="metric-label">Dependencies</div>
          </div>
          <div className="metric">
            <div className="metric-value">{formatBytes(repo.total_bytes)}</div>
            <div className="metric-label">Total size</div>
          </div>
          {status?.updatedAt && (
            <div className="metric">
              <div className="metric-value">
                {new Date(status.updatedAt * 1000).toLocaleDateString()}
              </div>
              <div className="metric-label">Indexed</div>
            </div>
          )}
        </div>
      </Panel>

      {/* C. Languages */}
      <Panel title="Languages">
        {topLanguages.length > 0 ? (
          <div className="language-list">
            {topLanguages.map((lang) => (
              <div key={lang.language} className="language-row">
                <span className="language-name">{lang.language}</span>
                <span className="language-count">{lang.files.toLocaleString()} files</span>
                <div className="language-bar">
                  <div className="language-bar-fill" style={{ width: `${lang.percent}%` }} />
                </div>
                <span className="language-share">{lang.percent.toFixed(1)}%</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No language data available.</p>
        )}
      </Panel>

      {/* D. Repository structure */}
      <Panel title="Directory structure">
        <RepoTree repositoryPath={repoPath} onSelectFile={handleOpenFile} />
      </Panel>

      {/* E. Architecture preview */}
      <Panel title="Architecture preview">
        <div className="overview-architecture">
          <div className="arch-stat">
            <div className="arch-value">{totalDeps.toLocaleString()}</div>
            <div className="arch-label">Dependencies</div>
          </div>
          <div className="arch-stat">
            <div className="arch-value">{data!.dependency_stats.resolved.toLocaleString()}</div>
            <div className="arch-label">Resolved</div>
          </div>
          <div className="arch-stat">
            <div className="arch-value">{data!.dependency_stats.ambiguous.toLocaleString()}</div>
            <div className="arch-label">Ambiguous</div>
          </div>
          <div className="arch-stat">
            <div className="arch-value">{data!.dependency_stats.unresolved.toLocaleString()}</div>
            <div className="arch-label">Unresolved</div>
          </div>
          <div className="arch-stat">
            <div className="arch-value">{cycleCount}</div>
            <div className="arch-label">Cycles</div>
          </div>
        </div>
        {cycleCount > 0 && (
          <div className="overview-cycles">
            <p className="muted">Detected circular dependencies:</p>
            <ul className="cycle-list">
              {data!.dependency_stats.cycle_count > 0 && (
                <li className="cycle-item">
                  {cycleCount} cycle{s(cycleCount)} detected &mdash; open the Dependency Graph to
                  explore.
                </li>
              )}
            </ul>
            <button
              className="button button-secondary"
              onClick={() => {
                setActiveView("graph");
              }}
            >
              Open dependency graph
            </button>
          </div>
        )}
      </Panel>

      {/* F. Analysis summary */}
      <Panel title="Analysis summary">
        <div className="overview-summary">
          <dl className="kv">
            <div className="kv-row">
              <dt>Files indexed</dt>
              <dd>{data?.index_status?.filesIndexed?.toLocaleString() ?? 0}</dd>
            </div>
            <div className="kv-row">
              <dt>Symbols extracted</dt>
              <dd>{totalSymbols.toLocaleString()}</dd>
            </div>
            <div className="kv-row">
              <dt>Dependencies resolved</dt>
              <dd>
                {`${data!.dependency_stats.resolved.toLocaleString()} of ${totalDeps.toLocaleString()}`}
              </dd>
            </div>
            <div className="kv-row">
              <dt>Unresolved dependencies</dt>
              <dd>{data!.dependency_stats.unresolved.toLocaleString()}</dd>
            </div>
            <div className="kv-row">
              <dt>Circular dependencies</dt>
              <dd>{cycleCount}</dd>
            </div>
            {data?.languages.length && (
              <div className="kv-row">
                <dt>Languages detected</dt>
                <dd>{data.languages.length}</dd>
              </div>
            )}
          </dl>
          <div className="symbol-kind-breakdown">
            <h3 className="symbol-kind-title">Symbols by kind</h3>
            <div className="symbol-kind-list">
              {data?.symbol_kind_counts.map((item) => (
                <div key={item.kind} className="symbol-kind-item">
                  <span className="symbol-kind-name">{item.kind}</span>
                  <span className="symbol-kind-count">{item.count.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}

function s(count: number): string {
  return count === 1 ? "" : "s";
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}
