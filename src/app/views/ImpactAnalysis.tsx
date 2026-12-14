import type { DependencyGraph, SymbolRow } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useApp } from "@/app/AppContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export function ImpactAnalysis() {
  const { repositoryPath, setSelectedLocation, setActiveView } = useApp();
  const [query, setQuery] = useState("");
  const [symbols, setSymbols] = useState<SymbolRow[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState<SymbolRow | null>(null);
  const [graph, setGraph] = useState<DependencyGraph | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadGraph = useCallback(async () => {
    if (!repositoryPath) return;
    setError(null);
    const result = await bridge.getDependencyGraph(repositoryPath);
    if (result.ok) {
      setGraph(result.data);
    } else {
      setError(result.error.message);
    }
  }, [repositoryPath]);

  useEffect(() => {
    loadGraph();
  }, [repositoryPath, loadGraph]);

  const handleSearchChange = useCallback(
    (next: string) => {
      setQuery(next);
      if (searchRef.current) clearTimeout(searchRef.current);
      searchRef.current = setTimeout(async () => {
        if (!repositoryPath) return;
        const trimmed = next.trim();
        if (!trimmed) {
          setSymbols([]);
          setSelectedSymbol(null);
          return;
        }
        setLoading(true);
        setError(null);
        const result = await bridge.searchSymbols(repositoryPath, {
          name: trimmed,
          limit: 100,
        });
        setLoading(false);
        if (result.ok) {
          setSymbols(result.data);
          setSelectedSymbol(null);
        } else {
          setError(result.error.message);
        }
      }, 150);
    },
    [repositoryPath],
  );

  const handleSelectSymbol = useCallback((symbol: SymbolRow) => {
    setSelectedSymbol(symbol);
  }, []);

  const handleOpenSource = useCallback(() => {
    if (!selectedSymbol || !repositoryPath) return;
    setSelectedLocation({
      repositoryPath,
      relativePath: selectedSymbol.filePath,
      line: selectedSymbol.startLine,
    });
    setActiveView("explorer");
  }, [selectedSymbol, repositoryPath, setSelectedLocation, setActiveView]);

  const nodeId = useMemo(
    () => (selectedSymbol ? `symbol:${selectedSymbol.filePath}:${selectedSymbol.name}` : null),
    [selectedSymbol],
  );

  const incoming = useMemo(() => {
    if (!nodeId || !graph) return [];
    return graph.edges.filter((e) => e.target === nodeId);
  }, [nodeId, graph]);

  const outgoing = useMemo(() => {
    if (!nodeId || !graph) return [];
    return graph.edges.filter((e) => e.source === nodeId);
  }, [nodeId, graph]);

  const impactDetails = useMemo(() => {
    if (!nodeId || !graph) return [];
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const seen = new Set<string>();
    const details: {
      name: string;
      kind: string;
      filePath: string | null;
      line: number | null;
      relationship: string;
      resolution: string;
    }[] = [];
    for (const edge of graph.edges) {
      if (edge.source !== nodeId && edge.target !== nodeId) continue;
      const otherId = edge.source === nodeId ? edge.target : edge.source;
      if (seen.has(otherId)) continue;
      seen.add(otherId);
      const node = byId.get(otherId);
      details.push({
        name: node?.label ?? otherId,
        kind: node?.kind ?? "unknown",
        filePath: node?.filePath ?? null,
        line: node?.startLine ?? null,
        relationship: edge.kind,
        resolution: edge.resolution,
      });
    }
    return details;
  }, [nodeId, graph]);

  const notIndexedNotice = () => (
    <div className="impact-empty">
      <p className="muted">
        Index the repository first, then search for a function, class, file or module to analyze its
        impact.
      </p>
    </div>
  );

  if (!repositoryPath) {
    return (
      <div className="impact">
        <h1 className="impact-title">Impact Analysis</h1>
        <p className="impact-sub">
          Open a repository to analyze which components a change could affect.
        </p>
      </div>
    );
  }

  return (
    <div className="impact">
      <h1 className="impact-title">Impact Analysis</h1>
      <p className="impact-sub">
        Select a function, class, file or module to see what could be affected by changing it.
      </p>

      <Panel title="Select a component">
        <div className="impact-selection">
          <input
            className="impact-search-input"
            placeholder="Search for a function, class, file or module&hellip;"
            value={query}
            onChange={(event) => handleSearchChange(event.target.value)}
          />
          {loading && <span className="spinner" />}
          {symbols.length > 0 && (
            <ul className="impact-symbol-list">
              {symbols.map((symbol) => (
                <li
                  key={`${symbol.filePath}:${symbol.startLine}:${symbol.name}`}
                  className={`impact-symbol-item ${
                    selectedSymbol?.name === symbol.name &&
                    selectedSymbol?.filePath === symbol.filePath
                      ? "impact-symbol-item-selected"
                      : ""
                  }`}
                  onClick={() => handleSelectSymbol(symbol)}
                >
                  <div className="impact-symbol-name">{symbol.name}</div>
                  <div className="impact-symbol-meta">
                    {symbol.kind} &middot; {symbol.filePath}:{symbol.startLine}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!loading && query.trim() && symbols.length === 0 && (
            <p className="muted">No components match.</p>
          )}
        </div>
      </Panel>

      {error && <div className="alert alert-error">{error}</div>}

      {repositoryPath && !graph && !error && (
        <p className="muted">Loading dependency graph&hellip;</p>
      )}

      {!selectedSymbol && notIndexedNotice()}

      {selectedSymbol && graph && (
        <div className="impact-shell">
          <section className="impact-overview">
            <Panel title="Selected component">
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
                  <dd className="file-path">{selectedSymbol.filePath}</dd>
                </div>
                <div className="kv-row">
                  <dt>Lines</dt>
                  <dd>
                    {selectedSymbol.startLine}&ndash;{selectedSymbol.endLine}
                  </dd>
                </div>
              </dl>
              <button className="button" onClick={handleOpenSource}>
                Open source
              </button>
            </Panel>

            <Panel title="Impact overview">
              <div className="impact-metrics">
                <div className="metric">
                  <div className="metric-value">{incoming.length}</div>
                  <div className="metric-label">Direct callers / dependents</div>
                </div>
                <div className="metric">
                  <div className="metric-value">{outgoing.length}</div>
                  <div className="metric-label">Direct dependencies</div>
                </div>
              </div>
              <div className="impact-disclaimer">
                <p className="muted impact-disclaimer-text">
                  Impact analysis is based on available static relationships and cannot guarantee
                  identification of every runtime effect.
                </p>
              </div>
            </Panel>
          </section>

          <aside className="impact-right">
            <Panel title="Impact details">
              {impactDetails.length === 0 ? (
                <p className="muted">No directly connected components detected.</p>
              ) : (
                <table className="impact-details-table">
                  <thead>
                    <tr>
                      <th>Component</th>
                      <th>Type</th>
                      <th>File</th>
                      <th>Location</th>
                      <th>Relationship</th>
                      <th>Resolution</th>
                    </tr>
                  </thead>
                  <tbody>
                    {impactDetails.map((item) => (
                      <tr key={`${item.filePath}:${item.line}:${item.name}`}>
                        <td>{item.name}</td>
                        <td>{item.kind}</td>
                        <td>{item.filePath ?? "&mdash;"}</td>
                        <td>{item.line != null ? `L${item.line}` : "&mdash;"}</td>
                        <td>{item.relationship}</td>
                        <td>{item.resolution}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel title="Relationships">
              <div className="impact-relationships">
                <div className="impact-relationship-group">
                  <h4 className="impact-relationship-title">Incoming</h4>
                  {incoming.length === 0 ? (
                    <p className="muted">None detected.</p>
                  ) : (
                    <ul className="impact-relationship-list">
                      {incoming.map((edge) => (
                        <li key={edge.id} className="impact-relationship-item">
                          <span className="impact-relationship-source">{edge.source}</span>
                          <span className="impact-relationship-kind">{edge.kind}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="impact-relationship-group">
                  <h4 className="impact-relationship-title">Outgoing</h4>
                  {outgoing.length === 0 ? (
                    <p className="muted">None detected.</p>
                  ) : (
                    <ul className="impact-relationship-list">
                      {outgoing.map((edge) => (
                        <li key={edge.id} className="impact-relationship-item">
                          <span className="impact-relationship-target">{edge.target}</span>
                          <span className="impact-relationship-kind">{edge.kind}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Panel>

            <Panel title="Related components">
              <div className="impact-related">
                <p className="muted">
                  Use the Architecture screen to explore the full dependency graph and connected
                  components.
                </p>
                <button
                  className="button button-secondary"
                  onClick={() => setActiveView("architecture")}
                >
                  Open architecture
                </button>
              </div>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
