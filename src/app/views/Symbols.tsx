import type { IndexStatusRecord, SymbolRow } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useCallback, useEffect, useRef, useState } from "react";

export function Symbols() {
  const [repoPath, setRepoPath] = useState("");
  const [status, setStatus] = useState<IndexStatusRecord | null>(null);
  const [symbols, setSymbols] = useState<SymbolRow[]>([]);
  const [fileFilter, setFileFilter] = useState("");
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [indexing, setIndexing] = useState(false);
  const mountedRef = useRef(true);

  const loadStatus = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    const result = await bridge.getIndexStatus(repoPath);
    if (mountedRef.current) {
      if (result.ok) setStatus(result.data ?? null);
      else setError(result.error);
    }
  }, [repoPath]);

  const loadSymbols = useCallback(async () => {
    if (!repoPath) return;
    const result = await bridge.getSymbols(repoPath, fileFilter || undefined);
    if (mountedRef.current) {
      if (result.ok) setSymbols(result.data);
      else setError(result.error);
    }
  }, [repoPath, fileFilter]);

  useEffect(() => {
    mountedRef.current = true;
    loadStatus();
    loadSymbols();
    return () => {
      mountedRef.current = false;
    };
  }, [repoPath, fileFilter, loadStatus, loadSymbols]);

  const handleIndex = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.indexRepository(repoPath);
    setIndexing(false);
    if (mountedRef.current) {
      if (result.ok) {
        loadStatus();
        loadSymbols();
      } else {
        setError(result.error);
      }
    }
  }, [repoPath, loadStatus, loadSymbols]);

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
        loadSymbols();
      } else {
        setError(result.error);
      }
    }
  }, [repoPath, loadStatus, loadSymbols]);

  const filtered = symbols.filter(
    (symbol) =>
      !fileFilter || symbol.name.includes(fileFilter) || symbol.filePath.includes(fileFilter),
  );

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

      <Panel title="Symbols">
        <div className="symbols-filter">
          <input
            className="symbols-input"
            placeholder="Filter by symbol name"
            value={fileFilter}
            onChange={(event) => setFileFilter(event.target.value)}
          />
        </div>
        {symbols.length === 0 && !indexing && (
          <p className="muted">No symbols indexed yet. Index a repository above.</p>
        )}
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
            {filtered.map((symbol) => (
              <tr key={`${symbol.filePath}:${symbol.startLine}:${symbol.name}`}>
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
      </Panel>
    </div>
  );
}
