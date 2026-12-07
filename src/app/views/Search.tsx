import type { ContentHit, SymbolRow } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useApp } from "@/app/AppContext";
import { useCallback, useEffect, useRef, useState } from "react";

export function Search() {
  const { repositoryPath, setSelectedLocation, setActiveView } = useApp();
  const [query, setQuery] = useState("");
  const [scopes, setScopes] = useState<("symbols" | "files" | "content")[]>([
    "symbols",
    "files",
    "content",
  ]);
  const [results, setResults] = useState<{
    symbols: SymbolRow[];
    files: string[];
    content: ContentHit[];
  }>({ symbols: [], files: [], content: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runSearch = useCallback(async () => {
    if (!repositoryPath) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ symbols: [], files: [], content: [] });
      return;
    }
    setLoading(true);
    setError(null);
    const fetched = await bridge.search(repositoryPath, trimmed, scopes);
    setLoading(false);
    setResults(fetched);
  }, [repositoryPath, query, scopes]);

  useEffect(() => {
    if (searchRef.current) clearTimeout(searchRef.current);
    searchRef.current = setTimeout(runSearch, 150);
  }, [runSearch]);

  const handleOpen = useCallback(
    (repositoryPath: string, relativePath: string, line: number) => {
      setSelectedLocation({ repositoryPath, relativePath, line });
      setActiveView("explorer");
    },
    [setSelectedLocation, setActiveView],
  );

  const symbolCount = results.symbols.length;
  const fileCount = results.files.length;
  const contentCount = results.content.length;
  const totalCount = symbolCount + fileCount + contentCount;

  if (!repositoryPath) {
    return (
      <div className="search">
        <h1 className="search-title">Search</h1>
        <p className="search-sub">
          Open a repository to search across files, symbols, and content.
        </p>
      </div>
    );
  }

  return (
    <div className="search">
      <h1 className="search-title">Search</h1>
      <p className="search-sub">
        Unified repository-wide search across files, symbols, and content.
      </p>

      <Panel title="Search">
        <div className="search-input-row">
          <input
            className="search-input"
            placeholder="Search repository&hellip;"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="search-scope-pills">
            {["symbols", "files", "content"].map((scope) => (
              <label
                key={scope}
                className={`search-scope-pill ${
                  scopes.includes(scope as any) ? "search-scope-pill-active" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={scopes.includes(scope as any)}
                  onChange={() => {
                    const next = scopes.includes(scope as any)
                      ? scopes.filter((s) => s !== scope)
                      : [...scopes, scope as any];
                    setScopes(next);
                  }}
                />
                {scope}
              </label>
            ))}
          </div>
        </div>
        {loading && <p className="muted">Searching&hellip;</p>}
        {error && <p className="error">{error}</p>}
      </Panel>

      {query.trim() && totalCount === 0 && !loading && !error && (
        <p className="muted search-empty">
          No results matching <strong>"{query}"</strong>.
        </p>
      )}

      {query.trim() && totalCount > 0 && !loading && !error && (
        <div className="search-results">
          <div className="search-summary">
            <span>{symbolCount} symbols</span>
            <span>{fileCount} files</span>
            <span>{contentCount} contents</span>
          </div>

          {symbolCount > 0 && (
            <Panel title="Symbols">
              <table className="symbols-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Kind</th>
                    <th>File</th>
                    <th>Lines</th>
                  </tr>
                </thead>
                <tbody>
                  {results.symbols.map((symbol) => (
                    <tr
                      key={`${symbol.filePath}:${symbol.startLine}:${symbol.name}`}
                      className="symbols-row"
                      onClick={() => handleOpen(repositoryPath, symbol.filePath, symbol.startLine)}
                    >
                      <td>{symbol.name}</td>
                      <td>{symbol.kind}</td>
                      <td>{symbol.filePath}</td>
                      <td>
                        {symbol.startLine}&ndash;{symbol.endLine}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}

          {fileCount > 0 && (
            <Panel title="Files">
              <ul className="symbols-list">
                {results.files.map((filePath) => (
                  <li
                    key={filePath}
                    className="symbols-list-item"
                    onClick={() => handleOpen(repositoryPath, filePath, 1)}
                  >
                    {filePath}
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {contentCount > 0 && (
            <Panel title="Contents">
              <ul className="symbols-list">
                {results.content.map((hit) => (
                  <li key={`${hit.filePath}:${hit.score}`} className="symbols-list-item">
                    <div className="symbols-content-path">{hit.filePath}</div>
                    <div
                      className="symbols-content-snippet"
                      dangerouslySetInnerHTML={{ __html: hit.snippet }}
                    />
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
