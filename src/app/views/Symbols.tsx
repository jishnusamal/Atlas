import type { ContentHit, SymbolKind, SymbolRow } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useApp } from "@/app/AppContext";
import { useCallback, useEffect, useRef, useState } from "react";

const SYMBOL_KINDS: SymbolKind[] = [
  "function",
  "class",
  "method",
  "interface",
  "type_alias",
  "enum",
  "variable",
  "import",
  "export",
];

const SEARCH_LIMIT = 200;

interface SearchResults {
  symbols: SymbolRow[];
  files: string[];
  content: ContentHit[];
}

export function Symbols() {
  const { setActiveView, setSelectedLocation } = useApp();
  const [repoPath, setRepoPath] = useState("");
  const [status, setStatus] = useState<{
    status: string;
    filesIndexed: number;
    symbolsCount: number;
  } | null>(null);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"symbols" | "files" | "content">("symbols");
  const [kindFilter, setKindFilter] = useState<SymbolKind | null>(null);
  const [directoryFilter, setDirectoryFilter] = useState("");
  const [fileFilter, setFileFilter] = useState("");
  const [isExportFilter, setIsExportFilter] = useState<"all" | "exported" | "not-exported">("all");
  const [results, setResults] = useState<SearchResults>({ symbols: [], files: [], content: [] });
  const [selectedSymbol, setSelectedSymbol] = useState<SymbolRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [indexing, setIndexing] = useState(false);
  const mountedRef = useRef(true);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadStatus = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    const result = await bridge.getIndexStatus(repoPath);
    if (mountedRef.current) {
      if (result.ok) setStatus(result.data ?? null);
      else setError(result.error);
    }
  }, [repoPath]);

  const runSearch = useCallback(async () => {
    if (!repoPath) {
      setResults({ symbols: [], files: [], content: [] });
      return;
    }
    setLoading(true);
    setError(null);
    const isExport =
      isExportFilter === "exported" ? true : isExportFilter === "not-exported" ? false : undefined;
    const [symbols, files, content] = await Promise.all([
      bridge.searchSymbols(repoPath, {
        name: query || undefined,
        kind: kindFilter || undefined,
        directory: directoryFilter || undefined,
        file: fileFilter || undefined,
        isExport,
        limit: SEARCH_LIMIT,
      }),
      bridge.searchFiles(repoPath, query || "", SEARCH_LIMIT),
      bridge.searchContent(repoPath, query || "", SEARCH_LIMIT),
    ]);
    if (!mountedRef.current) return;
    setLoading(false);
    if (!symbols.ok || !files.ok || !content.ok) {
      const first = [symbols, files, content].find((r) => !r.ok);
      setError(first ? first.error : { code: "search_error", message: "Search failed." });
      return;
    }
    setResults({
      symbols: symbols.data,
      files: files.data,
      content: content.data,
    });
  }, [repoPath, query, kindFilter, directoryFilter, fileFilter, isExportFilter]);

  const handleIndex = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.indexRepository(repoPath);
    setIndexing(false);
    if (mountedRef.current) {
      if (result.ok) {
        loadStatus();
        runSearch();
      } else {
        setError(result.error);
      }
    }
  }, [repoPath, loadStatus, runSearch]);

  useEffect(() => {
    mountedRef.current = true;
    loadStatus();
    runSearch();
    return () => {
      mountedRef.current = false;
      if (searchRef.current) clearTimeout(searchRef.current);
    };
  }, [repoPath, loadStatus, runSearch]);

  const handleCancel = useCallback(async () => {
    await bridge.cancelIndexing();
    setIndexing(false);
  }, []);

  const handleReindex = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.reindexRepository(repoPath);
    setIndexing(false);
    if (mountedRef.current) {
      if (result.ok) {
        loadStatus();
        runSearch();
      } else {
        setError(result.error);
      }
    }
  }, [repoPath, loadStatus, runSearch]);

  const handleSearchChange = useCallback(
    (next: string) => {
      setQuery(next);
      if (searchRef.current) clearTimeout(searchRef.current);
      searchRef.current = setTimeout(runSearch, 150);
    },
    [runSearch],
  );

  const handleFilterChange = useCallback(() => {
    if (searchRef.current) clearTimeout(searchRef.current);
    searchRef.current = setTimeout(runSearch, 150);
  }, [runSearch]);

  const handleSelect = useCallback(
    (location: { repositoryPath: string; relativePath: string; line: number }) => {
      setSelectedLocation(location);
      setActiveView("repository");
    },
    [setSelectedLocation, setActiveView],
  );

  const currentResults =
    scope === "symbols" ? results.symbols : scope === "files" ? results.files : results.content;
  const atLimit = currentResults.length >= SEARCH_LIMIT;
  const indexed = status?.status === "complete";

  if (!repoPath) {
    return (
      <div className="symbols">
        <h1 className="symbols-title">Symbols</h1>
        <p className="symbols-sub">
          Indexed TypeScript symbols, recovered from syntax and persisted locally.
        </p>
        <Panel title="Index a repository">
          <div className="symbols-toolbar">
            <input
              className="symbols-input"
              placeholder="Repository root path (e.g. /Users/you/project)"
              value={repoPath}
              onChange={(event) => setRepoPath(event.target.value)}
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
          <p className="muted">Choose a repository and index it to make its symbols searchable.</p>
        </Panel>
      </div>
    );
  }

  if (!indexed && !indexing) {
    return (
      <div className="symbols">
        <h1 className="symbols-title">Symbols</h1>
        <Panel title="Index a repository">
          <div className="symbols-toolbar">
            <input
              className="symbols-input"
              placeholder="Repository root path (e.g. /Users/you/project)"
              value={repoPath}
              onChange={(event) => setRepoPath(event.target.value)}
            />
            <button className="button" disabled={indexing || !repoPath} onClick={handleIndex}>
              {indexing ? "Indexing&hellip;" : "Index"}
            </button>
          </div>
          <p className="muted">No index yet for this repository. Index it to browse symbols.</p>
        </Panel>
      </div>
    );
  }

  const isExportBool =
    isExportFilter === "exported" ? true : isExportFilter === "not-exported" ? false : null;

  const filteredSymbols = results.symbols.filter((s) => {
    if (kindFilter && s.kind !== kindFilter) return false;
    if (directoryFilter && !s.filePath.startsWith(directoryFilter)) return false;
    if (fileFilter && s.filePath !== fileFilter) return false;
    if (isExportBool !== null && s.isExport !== isExportBool) return false;
    return true;
  });

  const symbolCount = filteredSymbols.length;
  const fileCount = results.files.length;
  const contentCount = results.content.length;
  const totalCount = symbolCount + fileCount + contentCount;

  return (
    <div className="symbols">
      <h1 className="symbols-title">Symbols</h1>
      <p className="symbols-sub">
        Search indexed TypeScript symbols, filenames, and file contents.
      </p>

      <Panel title="Index a repository">
        <div className="symbols-toolbar">
          <input
            className="symbols-input"
            placeholder="Repository root path (e.g. /Users/you/project)"
            value={repoPath}
            onChange={(event) => setRepoPath(event.target.value)}
          />
          <button className="button" disabled={indexing || !repoPath} onClick={handleIndex}>
            {indexing ? "Indexing&hellip;" : "Index"}
          </button>
          {indexing && (
            <button className="button button-secondary" onClick={handleCancel}>
              Cancel
            </button>
          )}
          <button
            className="button button-secondary"
            disabled={indexing || !status}
            onClick={handleReindex}
          >
            Re-index
          </button>
        </div>
        {error && (
          <p className="error">
            {error.code}: {error.message}
          </p>
        )}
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
          </dl>
        )}
      </Panel>

      <Panel title="Search">
        <div className="symbols-search">
          <input
            className="symbols-input symbols-search-input"
            placeholder="Search symbols, files, or contents&hellip;"
            value={query}
            onChange={(event) => handleSearchChange(event.target.value)}
          />
          <select
            className="symbols-input symbols-scope-select"
            value={scope}
            onChange={(event) => setScope(event.target.value as "symbols" | "files" | "content")}
          >
            <option value="symbols">Symbols</option>
            <option value="files">Files</option>
            <option value="content">Contents</option>
          </select>
        </div>

        <div className="symbols-filters">
          <label>
            <span>Kind</span>
            <select
              className="symbols-input symbols-kind-select"
              value={kindFilter ?? ""}
              onChange={(event) => setKindFilter((event.target.value as SymbolKind) || null)}
            >
              <option value="">All kinds</option>
              {SYMBOL_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Directory</span>
            <input
              className="symbols-input"
              placeholder="e.g. src/"
              value={directoryFilter}
              onChange={(event) => {
                setDirectoryFilter(event.target.value);
                handleFilterChange();
              }}
            />
          </label>
          <label>
            <span>File</span>
            <input
              className="symbols-input"
              placeholder="exact file path"
              value={fileFilter}
              onChange={(event) => {
                setFileFilter(event.target.value);
                handleFilterChange();
              }}
            />
          </label>
          <label className="symbols-export-label">
            <input
              type="radio"
              name="is-export"
              checked={isExportFilter === "all"}
              onChange={() => setIsExportFilter("all")}
            />
            All
            <input
              type="radio"
              name="is-export"
              checked={isExportFilter === "exported"}
              onChange={() => setIsExportFilter("exported")}
            />
            Exported
            <input
              type="radio"
              name="is-export"
              checked={isExportFilter === "not-exported"}
              onChange={() => setIsExportFilter("not-exported")}
            />
            Not exported
          </label>
        </div>
      </Panel>

      <Panel title="Results">
        <div className="symbols-tabs">
          <button
            className={`symbols-tab ${scope === "symbols" ? "symbols-tab-active" : ""}`}
            onClick={() => setScope("symbols")}
          >
            Symbols <span className="symbols-tab-count">({symbolCount})</span>
          </button>
          <button
            className={`symbols-tab ${scope === "files" ? "symbols-tab-active" : ""}`}
            onClick={() => setScope("files")}
          >
            Files <span className="symbols-tab-count">({fileCount})</span>
          </button>
          <button
            className={`symbols-tab ${scope === "content" ? "symbols-tab-active" : ""}`}
            onClick={() => setScope("content")}
          >
            Contents <span className="symbols-tab-count">({contentCount})</span>
          </button>
        </div>

        {loading && <p className="muted">Searching&hellip;</p>}

        {error && (
          <p className="error">
            {error.code}: {error.message}
          </p>
        )}

        {!loading && !error && totalCount === 0 && (
          <p className="muted symbols-empty">
            No results matching <strong>"{query}"</strong>. Try a different term or clear the
            filters.
          </p>
        )}

        {!loading && !error && totalCount > 0 && (
          <>
            {atLimit && (
              <p className="muted symbols-limit">
                Showing the first {SEARCH_LIMIT} matches across all scopes.
              </p>
            )}
            {scope === "symbols" ? (
              <table className="symbols-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Kind</th>
                    <th>File</th>
                    <th>Lines</th>
                    <th>Parent</th>
                    <th className="numeric">Export</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSymbols.map((symbol) => (
                    <tr
                      key={`${symbol.filePath}:${symbol.startLine}:${symbol.name}`}
                      className="symbols-row"
                      onClick={() => {
                        setSelectedSymbol(symbol);
                        handleSelect({
                          repositoryPath: repoPath,
                          relativePath: symbol.filePath,
                          line: symbol.startLine,
                        });
                      }}
                    >
                      <td>{symbol.name}</td>
                      <td>{symbol.kind}</td>
                      <td>{symbol.filePath}</td>
                      <td>
                        {symbol.startLine}&ndash;{symbol.endLine}
                      </td>
                      <td>{symbol.parentName ?? "&mdash;"}</td>
                      <td className="numeric">{symbol.isExport ? "\u2713" : "&mdash;"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : scope === "files" ? (
              <ul className="symbols-list">
                {results.files.map((filePath) => (
                  <li
                    key={filePath}
                    className="symbols-list-item"
                    onClick={() =>
                      handleSelect({ repositoryPath: repoPath, relativePath: filePath, line: 1 })
                    }
                  >
                    {filePath}
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="symbols-list">
                {results.content.map((hit) => (
                  <li
                    key={`${hit.filePath}:${hit.score}`}
                    className="symbols-list-item"
                    onClick={() =>
                      handleSelect({
                        repositoryPath: repoPath,
                        relativePath: hit.filePath,
                        line: 1,
                      })
                    }
                  >
                    <div className="symbols-content-path">{hit.filePath}</div>
                    <div
                      className="symbols-content-snippet"
                      dangerouslySetInnerHTML={{ __html: hit.snippet }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Panel>

      {selectedSymbol && (
        <Panel title="Symbol details">
          <dl className="kv">
            <div className="kv-row">
              <dt>Name</dt>
              <dd>{selectedSymbol.name}</dd>
            </div>
            <div className="kv-row">
              <dt>Kind</dt>
              <dd>{selectedSymbol.kind}</dd>
            </div>
            <div className="kv-row">
              <dt>File</dt>
              <dd>{selectedSymbol.filePath}</dd>
            </div>
            <div className="kv-row">
              <dt>Lines</dt>
              <dd>
                {selectedSymbol.startLine}&ndash;{selectedSymbol.endLine}
              </dd>
            </div>
            <div className="kv-row">
              <dt>Columns</dt>
              <dd>
                {selectedSymbol.startColumn}&ndash;{selectedSymbol.endColumn}
              </dd>
            </div>
            <div className="kv-row">
              <dt>Parent</dt>
              <dd>{selectedSymbol.parentName ?? "&mdash;"}</dd>
            </div>
            <div className="kv-row">
              <dt>Exported</dt>
              <dd>{selectedSymbol.isExport ? "Yes" : "No"}</dd>
            </div>
          </dl>
          <p className="muted symbols-note">
            Symbols are extracted syntactically (names, locations, parent/container and export
            status). Type information and relationships are not resolved, so no call-graph or type
            certainty is implied.
          </p>
          <button
            className="button"
            onClick={() =>
              handleSelect({
                repositoryPath: repoPath,
                relativePath: selectedSymbol.filePath,
                line: selectedSymbol.startLine,
              })
            }
          >
            Open source
          </button>
        </Panel>
      )}
    </div>
  );
}
