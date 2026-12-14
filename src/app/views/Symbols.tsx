import type { ContentHit, DependencyGraph, SymbolKind, SymbolRow } from "@/lib/tauri/types";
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
  const { repositoryPath, setSelectedLocation, setActiveView } = useApp();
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
  const [graph, setGraph] = useState<DependencyGraph | null>(null);
  const mountedRef = useRef(true);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadStatus = useCallback(async () => {
    if (!repositoryPath) return;
    setError(null);
    const result = await bridge.getIndexStatus(repositoryPath);
    if (mountedRef.current) {
      if (result.ok) setStatus(result.data ?? null);
      else setError(result.error);
    }
  }, [repositoryPath]);

  const loadGraph = useCallback(async () => {
    if (!repositoryPath) return;
    const result = await bridge.getDependencyGraph(repositoryPath);
    if (result.ok) {
      setGraph(result.data);
    }
  }, [repositoryPath]);

  const runSearch = useCallback(async () => {
    if (!repositoryPath) {
      setResults({ symbols: [], files: [], content: [] });
      return;
    }
    setLoading(true);
    setError(null);
    const isExport =
      isExportFilter === "exported" ? true : isExportFilter === "not-exported" ? false : undefined;
    const [symbols, files, content] = await Promise.all([
      bridge.searchSymbols(repositoryPath, {
        name: query || undefined,
        kind: kindFilter || undefined,
        directory: directoryFilter || undefined,
        file: fileFilter || undefined,
        isExport,
        limit: SEARCH_LIMIT,
      }),
      bridge.searchFiles(repositoryPath, query || "", SEARCH_LIMIT),
      bridge.searchContent(repositoryPath, query || "", SEARCH_LIMIT),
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
  }, [repositoryPath, query, kindFilter, directoryFilter, fileFilter, isExportFilter]);

  const handleIndex = useCallback(async () => {
    if (!repositoryPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.indexRepository(repositoryPath);
    setIndexing(false);
    if (mountedRef.current) {
      if (result.ok) {
        loadStatus();
        runSearch();
      } else {
        setError(result.error);
      }
    }
  }, [repositoryPath, loadStatus, runSearch]);

  useEffect(() => {
    mountedRef.current = true;
    loadStatus();
    runSearch();
    loadGraph();
    return () => {
      mountedRef.current = false;
      if (searchRef.current) clearTimeout(searchRef.current);
    };
  }, [repositoryPath, loadStatus, runSearch, loadGraph]);

  const handleCancel = useCallback(async () => {
    await bridge.cancelIndexing();
    setIndexing(false);
  }, []);

  const handleReindex = useCallback(async () => {
    if (!repositoryPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.reindexRepository(repositoryPath);
    setIndexing(false);
    if (mountedRef.current) {
      if (result.ok) {
        loadStatus();
        runSearch();
      } else {
        setError(result.error);
      }
    }
  }, [repositoryPath, loadStatus, runSearch]);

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
      setActiveView("explorer");
    },
    [setSelectedLocation, setActiveView],
  );

  const currentResults =
    scope === "symbols" ? results.symbols : scope === "files" ? results.files : results.content;
  const atLimit = currentResults.length >= SEARCH_LIMIT;
  const indexed = status?.status === "complete";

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

  if (!repositoryPath) {
    return (
      <div className="symbols">
        <h1 className="symbols-title">Symbols</h1>
        <p className="symbols-sub">Open a repository to browse its indexed TypeScript symbols.</p>
      </div>
    );
  }

  if (!indexed && !indexing) {
    return (
      <div className="symbols">
        <h1 className="symbols-title">Symbols</h1>
        <Panel title="Index a repository">
          <div className="symbols-toolbar">
            <button className="button" disabled={indexing || !repositoryPath} onClick={handleIndex}>
              {indexing ? "Indexing&hellip;" : "Index"}
            </button>
          </div>
          <p className="muted">No index yet for this repository. Index it to browse symbols.</p>
        </Panel>
      </div>
    );
  }

  return (
    <div className="symbols">
      <h1 className="symbols-title">Symbols</h1>
      <p className="symbols-sub">
        Search indexed TypeScript symbols, filenames, and file contents.
      </p>

      <Panel title="Indexing status">
        <div className="symbols-toolbar">
          <button className="button" disabled={indexing} onClick={handleIndex}>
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

      <div className="symbols-shell">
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
                            repositoryPath: repositoryPath,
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
                        handleSelect({
                          repositoryPath: repositoryPath,
                          relativePath: filePath,
                          line: 1,
                        })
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
                          repositoryPath: repositoryPath,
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

        {selectedSymbol && graph && (
          <>
            <SymbolDetailsPanel
              symbol={selectedSymbol}
              graph={graph}
              onOpenSource={() => {
                handleSelect({
                  repositoryPath: repositoryPath,
                  relativePath: selectedSymbol.filePath,
                  line: selectedSymbol.startLine,
                });
              }}
            />
          </>
        )}
        {selectedSymbol && !graph && (
          <SymbolDetailsPanel
            symbol={selectedSymbol}
            onOpenSource={() => {
              handleSelect({
                repositoryPath: repositoryPath,
                relativePath: selectedSymbol.filePath,
                line: selectedSymbol.startLine,
              });
            }}
          />
        )}
      </div>
    </div>
  );
}

function SymbolDetailsPanel({
  symbol,
  graph,
  onOpenSource,
}: {
  symbol: SymbolRow;
  graph?: DependencyGraph | null;
  onOpenSource: () => void;
}) {
  const nodeId = `symbol:${symbol.filePath}:${symbol.name}`;
  const outRefs = graph
    ? graph.edges.filter((e) => e.source === nodeId && e.kind === "symbol_ref")
    : [];
  const inRefs = graph
    ? graph.edges.filter((e) => e.target === nodeId && e.kind === "symbol_ref")
    : [];
  const callerNames = new Set<string>();
  for (const edge of inRefs) {
    const node = graph?.nodes.find((n) => n.id === edge.source);
    if (node?.symbolName) callerNames.add(node.symbolName);
  }

  return (
    <Panel title="Symbol details">
      <dl className="kv">
        <div className="kv-row">
          <dt>Name</dt>
          <dd>{symbol.name}</dd>
        </div>
        <div className="kv-row">
          <dt>Kind</dt>
          <dd>{symbol.kind}</dd>
        </div>
        <div className="kv-row">
          <dt>File</dt>
          <dd className="file-path">{symbol.filePath}</dd>
        </div>
        <div className="kv-row">
          <dt>Lines</dt>
          <dd>
            {symbol.startLine}&ndash;{symbol.endLine}
          </dd>
        </div>
        <div className="kv-row">
          <dt>Columns</dt>
          <dd>
            {symbol.startColumn}&ndash;{symbol.endColumn}
          </dd>
        </div>
        <div className="kv-row">
          <dt>Parent</dt>
          <dd>{symbol.parentName ?? "&mdash;"}</dd>
        </div>
        <div className="kv-row">
          <dt>Exported</dt>
          <dd>{symbol.isExport ? "Yes" : "No"}</dd>
        </div>
        <div className="kv-row">
          <dt>Incoming refs</dt>
          <dd>{inRefs.length}</dd>
        </div>
        <div className="kv-row">
          <dt>Outgoing refs</dt>
          <dd>{outRefs.length}</dd>
        </div>
        <div className="kv-row">
          <dt>Callers</dt>
          <dd>{callerNames.size}</dd>
        </div>
      </dl>
      {graph && inRefs.length > 0 && (
        <div className="symbols-section">
          <h3 className="symbols-section-title">Callers</h3>
          <ul className="symbols-list">
            {[...callerNames].map((name) => (
              <li key={name} className="symbols-list-item">
                {name}
              </li>
            ))}
          </ul>
        </div>
      )}
      {graph && outRefs.length > 0 && (
        <div className="symbols-section">
          <h3 className="symbols-section-title">Outgoing references</h3>
          <ul className="symbols-list">
            {outRefs.map((edge) => {
              const target = graph.nodes.find((n) => n.id === edge.target);
              return (
                <li key={edge.id} className="symbols-list-item">
                  {target?.symbolName ?? edge.target}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="muted symbols-note">
        Symbols are extracted syntactically (names, locations, parent/container and export status).
        Relationships are derived from the static dependency graph; type information and call-graph
        certainty are not implied.
      </p>
      <button className="button" onClick={onOpenSource}>
        Open source
      </button>
    </Panel>
  );
}
