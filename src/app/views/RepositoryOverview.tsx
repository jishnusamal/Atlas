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
      setActiveView("explorer");
    },
    [repoPath, setSelectedLocation, setActiveView],
  );

  const handleOpenView = useCallback(
    (view: string) => {
      setActiveView(view as any);
    },
    [setActiveView],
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

  if (!repoPath) {
    return (
      <div className="overview">
        <h1 className="overview-title">Repository Dashboard</h1>
        <p className="overview-sub">
          Open a repository to see its structure, symbols, and dependencies.
        </p>
        <Panel title="Open a repository">
          <p className="muted">
            Use the Welcome screen or the repository switcher in the sidebar to open a folder.
          </p>
        </Panel>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="overview">
        <h1 className="overview-title">Repository Dashboard</h1>
        <Panel title="Loading repository">
          <p className="muted">Loading repository data&hellip;</p>
        </Panel>
      </div>
    );
  }

  if (error) {
    return (
      <div className="overview">
        <h1 className="overview-title">Repository Dashboard</h1>
        <div className="alert alert-error">{error.message}</div>
      </div>
    );
  }

  const repo = data.repo;
  const status = data.index_status;
  const indexed = status?.status === "complete";
  const indexStatus = status?.status ?? "not_indexed";
  const totalFiles = repo.file_count;
  const totalDirectories = repo.directory_count;
  const totalSymbols = data.total_symbols;
  const totalDeps = data.dependency_stats.total;
  const cycleCount = data.dependency_stats.cycle_count;

  const languageStats = useMemo(() => {
    const totalFilesF = Math.max(totalFiles, 1);
    return data.languages.map((lang) => ({
      ...lang,
      percent: Math.round((lang.files / totalFilesF) * 100 * 10) / 10,
    }));
  }, [data.languages, totalFiles]);

  const topLanguages = languageStats.slice(0, 8);
  const topSymbols = (data.symbol_kind_counts ?? []).slice(0, 6);
  const kindCountMap = new Map((data.symbol_kind_counts ?? []).map((s) => [s.kind, s.count]));
  const totalFunctions = kindCountMap.get("function") ?? 0;
  const totalClasses = kindCountMap.get("class") ?? 0;
  const totalInterfaces = kindCountMap.get("interface") ?? 0;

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
            {indexing ? "Reanalysing&hellip;" : "Re-index"}
          </button>
          {indexing && (
            <button className="button button-secondary" onClick={handleCancel}>
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* B. Quick navigation */}
      <Panel title="Quick navigation">
        <div className="overview-quick-nav">
          <button className="button button-outline" onClick={() => handleOpenView("explorer")}>
            Explorer
          </button>
          <button className="button button-outline" onClick={() => handleOpenView("architecture")}>
            Architecture
          </button>
          <button className="button button-outline" onClick={() => handleOpenView("symbols")}>
            Symbols
          </button>
          <button className="button button-outline" onClick={() => handleOpenView("impact")}>
            Impact
          </button>
        </div>
      </Panel>

      {/* C. Repository metrics */}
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
            <div className="metric-value">{totalFunctions.toLocaleString()}</div>
            <div className="metric-label">Functions</div>
          </div>
          <div className="metric">
            <div className="metric-value">{totalClasses.toLocaleString()}</div>
            <div className="metric-label">Classes</div>
          </div>
          <div className="metric">
            <div className="metric-value">{totalInterfaces.toLocaleString()}</div>
            <div className="metric-label">Interfaces</div>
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
              <div className="metric-label">Last indexed</div>
            </div>
          )}
        </div>
      </Panel>

      {/* D. Languages */}
      <Panel title="Detected languages">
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

      {/* E. Symbols by kind */}
      <Panel title="Symbols by kind">
        {topSymbols.length > 0 ? (
          <div className="symbol-kind-list">
            {topSymbols.map((item) => (
              <div key={item.kind} className="symbol-kind-item">
                <span className="symbol-kind-name">{item.kind}</span>
                <span className="symbol-kind-count">{item.count.toLocaleString()}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No symbols extracted yet.</p>
        )}
      </Panel>

      {/* F. Repository structure */}
      <Panel title="Directory structure">
        <RepoTree repositoryPath={repoPath} onSelectFile={handleOpenFile} />
      </Panel>

      {/* G. Architecture preview */}
      <Panel title="Architecture preview">
        <div className="overview-architecture">
          <div className="arch-stat">
            <div className="arch-value">{totalDeps.toLocaleString()}</div>
            <div className="arch-label">Dependencies</div>
          </div>
          <div className="arch-stat">
            <div className="arch-value">{data.dependency_stats.resolved.toLocaleString()}</div>
            <div className="arch-label">Resolved</div>
          </div>
          <div className="arch-stat">
            <div className="arch-value">{data.dependency_stats.ambiguous.toLocaleString()}</div>
            <div className="arch-label">Ambiguous</div>
          </div>
          <div className="arch-stat">
            <div className="arch-value">{data.dependency_stats.unresolved.toLocaleString()}</div>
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
              <li className="cycle-item">
                {cycleCount} cycle{s(cycleCount)} detected &mdash; open the Architecture screen to
                explore.
              </li>
            </ul>
            <button
              className="button button-secondary"
              onClick={() => handleOpenView("architecture")}
            >
              Open architecture
            </button>
          </div>
        )}
      </Panel>

      {/* H. Analysis summary */}
      <Panel title="Analysis summary">
        <div className="overview-summary">
          <dl className="kv">
            <div className="kv-row">
              <dt>Files indexed</dt>
              <dd>{status?.filesIndexed?.toLocaleString() ?? 0}</dd>
            </div>
            <div className="kv-row">
              <dt>Symbols extracted</dt>
              <dd>{totalSymbols.toLocaleString()}</dd>
            </div>
            <div className="kv-row">
              <dt>Dependencies resolved</dt>
              <dd>
                {`${data.dependency_stats.resolved.toLocaleString()} of ${totalDeps.toLocaleString()}`}
              </dd>
            </div>
            <div className="kv-row">
              <dt>Unresolved dependencies</dt>
              <dd>{data.dependency_stats.unresolved.toLocaleString()}</dd>
            </div>
            <div className="kv-row">
              <dt>Circular dependencies</dt>
              <dd>{cycleCount}</dd>
            </div>
            {data.languages.length && (
              <div className="kv-row">
                <dt>Languages detected</dt>
                <dd>{data.languages.length}</dd>
              </div>
            )}
          </dl>
        </div>
      </Panel>

      {indexing && (
        <div className="overview-indexing">
          <span className="spinner" /> Indexing repository&hellip;
        </div>
      )}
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
