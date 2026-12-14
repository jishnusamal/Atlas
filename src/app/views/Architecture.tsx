import type { DependencyGraph, GraphEdge, GraphNode } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useApp } from "@/app/AppContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, Controls, Background, type Node, type Edge, useReactFlow } from "reactflow";
import "reactflow/dist/style.css";

const REPO_NODE_ID = "repo";

interface GraphNodeData {
  label: string;
  kind: string;
  filePath: string | null;
  symbolName: string | null;
  startLine: number | null;
}

interface ReactFlowNode extends Node<GraphNodeData> {}

function toReactFlowNode(node: GraphNode, position: { x: number; y: number }): ReactFlowNode {
  return {
    id: node.id,
    position,
    style: {
      background: nodeColor(node.kind),
      color: "#ffffff",
      border: "none",
      borderRadius: 6,
      padding: "6px 10px",
      fontSize: 11,
      fontWeight: 600,
    },
    data: {
      label: node.label,
      kind: node.kind,
      filePath: node.filePath ?? null,
      symbolName: node.symbolName ?? null,
      startLine: node.startLine ?? null,
    },
  } as ReactFlowNode;
}

function toReactFlowEdge(edge: GraphEdge): Edge {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    type: "default",
    animated: false,
    style: edgeStyle(edge.resolution),
  };
}

function edgeStyle(resolution: string): React.CSSProperties {
  switch (resolution) {
    case "resolved":
      return { stroke: "#2563eb", strokeWidth: 2, opacity: 0.9 };
    case "ambiguous":
      return { stroke: "#d97706", strokeWidth: 2, strokeDasharray: "6 4", opacity: 0.8 };
    case "unresolved":
    default:
      return { stroke: "#9ca3af", strokeWidth: 1.5, strokeDasharray: "4 4", opacity: 0.5 };
  }
}

function nodeColor(kind: string): string {
  switch (kind) {
    case "repository":
      return "#1f2937";
    case "file":
      return "#2563eb";
    case "symbol":
      return "#059669";
    default:
      return "#6b7280";
  }
}

export function Architecture() {
  const { repositoryPath, setSelectedLocation, setActiveView } = useApp();
  const [status, setStatus] = useState<{
    status: string;
    filesIndexed: number;
    symbolsCount: number;
  } | null>(null);
  const [graph, setGraph] = useState<DependencyGraph | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [indexing, setIndexing] = useState(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [nodeKindFilter, setNodeKindFilter] = useState<"all" | "repository" | "file" | "symbol">(
    "all",
  );
  const [edgeKindFilter, setEdgeKindFilter] = useState<
    "all" | "import" | "re_export" | "symbol_ref"
  >("all");
  const [resolutionFilter, setResolutionFilter] = useState<
    "all" | "resolved" | "ambiguous" | "unresolved"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [graphLevel, setGraphLevel] = useState<"repository" | "module" | "file" | "symbol">(
    "repository",
  );

  const reactFlowInstance = useRef<ReturnType<typeof useReactFlow> | null>(null);

  const loadStatus = useCallback(async () => {
    if (!repositoryPath) return;
    const result = await bridge.getIndexStatus(repositoryPath);
    if (result.ok) setStatus(result.data ?? null);
    else setError(result.error);
  }, [repositoryPath]);

  const loadGraph = useCallback(async () => {
    if (!repositoryPath) {
      setGraph(null);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await bridge.getDependencyGraph(repositoryPath);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      setGraph(null);
      return;
    }
    setGraph(result.data);
    setSelectedNodeId(null);
    setFocused(false);
  }, [repositoryPath]);

  useEffect(() => {
    loadStatus();
    loadGraph();
  }, [repositoryPath, loadStatus, loadGraph]);

  const handleIndex = useCallback(async () => {
    if (!repositoryPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.indexRepository(repositoryPath);
    setIndexing(false);
    if (result.ok) {
      loadStatus();
      loadGraph();
    } else {
      setError(result.error);
    }
  }, [repositoryPath, loadStatus, loadGraph]);

  const handleCancel = useCallback(async () => {
    await bridge.cancelIndexing();
    setIndexing(false);
  }, []);

  const reactFlowNodes = useMemo(() => {
    if (!graph) return [];
    return layoutNodes(graph);
  }, [graph]);

  const visibleNodeIds = useMemo(() => {
    if (!graph || !reactFlowNodes.length) return new Set<string>();
    const byId = new Map(reactFlowNodes.map((n) => [n.id, n]));
    let candidates = new Set(reactFlowNodes.map((n) => n.id));
    candidates.add(REPO_NODE_ID);

    // Graph level filtering: repository / module / file / symbol.
    // "module" and "file" both surface file nodes, since the engine indexes
    // files rather than a separate module abstraction.
    if (graphLevel === "repository") {
      candidates = new Set([REPO_NODE_ID]);
    } else if (graphLevel === "symbol") {
      candidates = new Set([...candidates].filter((id) => byId.get(id)?.data.kind === "symbol"));
    } else {
      candidates = new Set([...candidates].filter((id) => byId.get(id)?.data.kind === "file"));
    }

    if (nodeKindFilter !== "all") {
      candidates = new Set(
        [...candidates].filter((id) => {
          const node = byId.get(id);
          return node?.data.kind === nodeKindFilter;
        }),
      );
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      candidates = new Set(
        [...candidates].filter((id) => {
          const node = byId.get(id);
          return node?.data.label.toLowerCase().includes(q);
        }),
      );
    }

    if (focused && selectedNodeId && byId.has(selectedNodeId)) {
      const neighborIds = new Set<string>([selectedNodeId]);
      for (const edge of graph.edges) {
        if (edge.source === selectedNodeId && byId.has(edge.target)) neighborIds.add(edge.target);
        if (edge.target === selectedNodeId && byId.has(edge.source)) neighborIds.add(edge.source);
      }
      candidates = new Set([...candidates].filter((id) => neighborIds.has(id)));
    }

    return candidates;
  }, [graph, reactFlowNodes, nodeKindFilter, searchQuery, focused, selectedNodeId]);

  const visibleEdges = useMemo(() => {
    if (!graph) return [];
    return graph.edges.filter((edge) => {
      if (!visibleNodeIds.has(edge.source) || !visibleNodeIds.has(edge.target)) return false;
      if (edgeKindFilter !== "all" && edge.kind !== edgeKindFilter) return false;
      if (resolutionFilter !== "all" && edge.resolution !== resolutionFilter) return false;
      return true;
    });
  }, [graph, visibleNodeIds, edgeKindFilter, resolutionFilter]);

  useEffect(() => {
    if (reactFlowInstance.current) {
      reactFlowInstance.current.fitView();
    }
  }, [graph, visibleNodeIds]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId || !graph) return null;
    return graph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [selectedNodeId, graph]);

  const nodeEdges = useMemo(() => {
    if (!selectedNodeId || !graph) return [];
    return graph.edges.filter((e) => e.source === selectedNodeId || e.target === selectedNodeId);
  }, [selectedNodeId, graph]);

  const connectedNodes = useMemo(() => {
    if (!selectedNodeId || !graph) return [];
    const neighborIds = new Set<string>();
    for (const edge of graph.edges) {
      if (edge.source === selectedNodeId) neighborIds.add(edge.target);
      if (edge.target === selectedNodeId) neighborIds.add(edge.source);
    }
    return graph.nodes.filter((n) => neighborIds.has(n.id));
  }, [selectedNodeId, graph]);

  const onInit = useCallback((instance: ReturnType<typeof useReactFlow>) => {
    reactFlowInstance.current = instance;
    instance.fitView();
  }, []);

  const handleFitView = useCallback(() => {
    reactFlowInstance.current?.fitView();
  }, []);

  const handleOpenSource = useCallback(() => {
    if (!selectedNode || !repositoryPath) return;
    const filePath = selectedNode.filePath;
    if (!filePath) return;
    setSelectedLocation({
      repositoryPath,
      relativePath: filePath,
      line: selectedNode.startLine ?? 1,
    });
    setActiveView("explorer");
  }, [selectedNode, repositoryPath, setSelectedLocation, setActiveView]);

  const handleToggleFocus = useCallback(() => {
    setFocused((prev) => !prev);
    if (!focused) setSelectedNodeId(selectedNodeId);
  }, [focused, selectedNodeId]);

  const handleClearFocus = useCallback(() => {
    setFocused(false);
    setSelectedNodeId(null);
  }, []);

  const indexed = status?.status === "complete";
  const cycleCount = graph?.cycles.length ?? 0;

  if (!repositoryPath) {
    return (
      <div className="architecture">
        <h1 className="architecture-title">Architecture</h1>
        <p className="architecture-sub">
          Open a repository to explore its interactive dependency graph.
        </p>
      </div>
    );
  }

  if (!indexed && !indexing && !graph) {
    return (
      <div className="architecture">
        <h1 className="architecture-title">Architecture</h1>
        <Panel title="Index a repository">
          <div className="architecture-toolbar">
            <button className="button" disabled={indexing || !repositoryPath} onClick={handleIndex}>
              {indexing ? "Indexing&hellip;" : "Index"}
            </button>
            {indexing && (
              <button className="button button-secondary" onClick={handleCancel}>
                Cancel
              </button>
            )}
          </div>
          <p className="muted">No index yet for this repository. Index it to build the graph.</p>
        </Panel>
      </div>
    );
  }

  return (
    <div className="architecture">
      <div className="architecture-shell">
        {/* Left panel */}
        <aside className="architecture-left">
          <Panel title="Repository structure">
            <div className="architecture-levels">
              <button
                className={`architecture-level-button ${graphLevel === "repository" ? "architecture-level-active" : ""}`}
                onClick={() => setGraphLevel("repository")}
              >
                Repository
              </button>
              <button
                className={`architecture-level-button ${graphLevel === "module" ? "architecture-level-active" : ""}`}
                onClick={() => setGraphLevel("module")}
              >
                Module
              </button>
              <button
                className={`architecture-level-button ${graphLevel === "file" ? "architecture-level-active" : ""}`}
                onClick={() => setGraphLevel("file")}
              >
                File
              </button>
              <button
                className={`architecture-level-button ${graphLevel === "symbol" ? "architecture-level-active" : ""}`}
                onClick={() => setGraphLevel("symbol")}
              >
                Symbol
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
              </dl>
            )}
          </Panel>

          <Panel title="Graph navigation">
            <div className="architecture-search">
              <input
                className="architecture-search-input"
                placeholder="Search nodes&hellip;"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>
            <div className="architecture-filters">
              <label>
                <span>Node kind</span>
                <select
                  className="architecture-select"
                  value={nodeKindFilter}
                  onChange={(event) =>
                    setNodeKindFilter(event.target.value as typeof nodeKindFilter)
                  }
                >
                  <option value="all">All</option>
                  <option value="repository">Repository</option>
                  <option value="file">File</option>
                  <option value="symbol">Symbol</option>
                </select>
              </label>
              <label>
                <span>Edge resolution</span>
                <select
                  className="architecture-select"
                  value={resolutionFilter}
                  onChange={(event) =>
                    setResolutionFilter(event.target.value as typeof resolutionFilter)
                  }
                >
                  <option value="all">All</option>
                  <option value="resolved">Resolved</option>
                  <option value="ambiguous">Ambiguous</option>
                  <option value="unresolved">Unresolved</option>
                </select>
              </label>
              <label>
                <span>Edge kind</span>
                <select
                  className="architecture-select"
                  value={edgeKindFilter}
                  onChange={(event) =>
                    setEdgeKindFilter(event.target.value as typeof edgeKindFilter)
                  }
                >
                  <option value="all">All</option>
                  <option value="import">Import</option>
                  <option value="re_export">Re-export</option>
                  <option value="symbol_ref">Symbol ref</option>
                </select>
              </label>
            </div>
          </Panel>
        </aside>

        {/* Central workspace */}
        <section className="architecture-center">
          <div className="architecture-header">
            <h1 className="architecture-title">Architecture</h1>
            <div className="architecture-summary">
              <span>{graph?.nodes.length ?? 0} nodes</span>
              <span>{graph?.edges.length ?? 0} edges</span>
              <span>
                {cycleCount} cycle{s(cycleCount)}
              </span>
            </div>
          </div>
          {error && <div className="alert alert-error">{error.message}</div>}
          <div className="architecture-surface">
            <ReactFlow
              nodes={reactFlowNodes.filter((n) => visibleNodeIds.has(n.id))}
              edges={visibleEdges.map(toReactFlowEdge)}
              onInit={onInit}
              onNodeClick={(_, node) => {
                setSelectedNodeId(node.id);
                setFocused(false);
              }}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setFocused(false);
              }}
              zoomOnScroll
              panOnScroll
              panOnDrag
            >
              <Controls />
              <Background />
            </ReactFlow>
          </div>
          <div className="architecture-controls">
            <div className="architecture-controls-group">
              <button
                className="button button-secondary"
                onClick={handleFitView}
                disabled={loading}
              >
                Reset visualization
              </button>
              <button
                className="button button-secondary"
                onClick={handleToggleFocus}
                disabled={!selectedNodeId}
              >
                {focused ? "Show full graph" : "Focus neighborhood"}
              </button>
              <button className="button button-secondary" onClick={handleClearFocus}>
                Clear selection
              </button>
            </div>
            {loading && <span className="muted">Building graph&hellip;</span>}
          </div>
          {cycleCount > 0 && (
            <Panel title="Circular dependencies">
              <p className="muted">
                The following dependency cycles were detected. Edges taking part in a cycle are
                highlighted.
              </p>
              <ul className="architecture-cycle-list">
                {graph?.cycles.map((cycle, index) => (
                  <li key={index} className="architecture-cycle-item">
                    {cycle.join(" &rarr; ")}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </section>

        {/* Right contextual panel */}
        {selectedNode && (
          <aside className="architecture-right">
            <Panel title="Node details">
              <dl className="kv">
                <div className="kv-row">
                  <dt>Name</dt>
                  <dd>{selectedNode.label}</dd>
                </div>
                <div className="kv-row">
                  <dt>Type</dt>
                  <dd>{selectedNode.kind}</dd>
                </div>
                {selectedNode.filePath && (
                  <div className="kv-row">
                    <dt>File</dt>
                    <dd className="file-path">{selectedNode.filePath}</dd>
                  </div>
                )}
                {selectedNode.symbolName && (
                  <div className="kv-row">
                    <dt>Symbol</dt>
                    <dd>{selectedNode.symbolName}</dd>
                  </div>
                )}
                {selectedNode.startLine != null && (
                  <div className="kv-row">
                    <dt>Line</dt>
                    <dd>{selectedNode.startLine}</dd>
                  </div>
                )}
                <div className="kv-row">
                  <dt>Connected edges</dt>
                  <dd>{nodeEdges.length}</dd>
                </div>
              </dl>
              <div className="architecture-node-actions">
                <button
                  className="button"
                  onClick={handleOpenSource}
                  disabled={!selectedNode.filePath}
                >
                  Open source
                </button>
              </div>
              <div className="architecture-node-edges">
                <h3 className="architecture-edge-section-title">Incoming dependencies</h3>
                <ul className="architecture-edge-list">
                  {nodeEdges
                    .filter((e) => e.target === selectedNodeId)
                    .map((e) => (
                      <li key={e.id} className="architecture-edge-item">
                        {e.source}
                      </li>
                    ))}
                </ul>
                <h3 className="architecture-edge-section-title">Outgoing dependencies</h3>
                <ul className="architecture-edge-list">
                  {nodeEdges
                    .filter((e) => e.source === selectedNodeId)
                    .map((e) => (
                      <li key={e.id} className="architecture-edge-item">
                        {e.target}
                      </li>
                    ))}
                </ul>
                {connectedNodes.length > 0 && (
                  <div className="architecture-node-edges">
                    <h3 className="architecture-edge-section-title">Connected components</h3>
                    <ul className="architecture-edge-list">
                      {connectedNodes.map((node) => (
                        <li
                          key={node.id}
                          className="architecture-edge-item"
                          onClick={() => {
                            setSelectedNodeId(node.id);
                            setFocused(false);
                          }}
                          style={{ cursor: "pointer" }}
                        >
                          {node.label} <span className="architecture-node-kind">({node.kind})</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Panel>
          </aside>
        )}
      </div>
    </div>
  );
}

function s(count: number): string {
  return count === 1 ? "" : "s";
}

function layoutNodes(graph: DependencyGraph): ReactFlowNode[] {
  const nodes = graph.nodes;
  const positions = new Map<string, { x: number; y: number }>();

  const repoNode = nodes.find((n) => n.id === REPO_NODE_ID);
  const fileNodes = nodes.filter((n) => n.kind === "file");
  const symbolNodes = nodes.filter((n) => n.kind === "symbol");

  if (repoNode) positions.set(REPO_NODE_ID, { x: 300, y: 300 });

  fileNodes.forEach((node, index) => {
    positions.set(node.id, { x: 620, y: 100 + index * 150 });
  });

  const symbolIndexByFile = new Map<string, number>();
  symbolNodes.forEach((node) => {
    const filePath = node.filePath;
    const fileNode = fileNodes.find((n) => n.label === filePath);
    if (!fileNode) {
      positions.set(node.id, { x: 900, y: 100 + symbolIndexByFile.size * 150 });
      return;
    }
    const filePos = positions.get(fileNode.id);
    if (!filePos) return;
    const count = symbolIndexByFile.get(fileNode.id) ?? 0;
    symbolIndexByFile.set(fileNode.id, count + 1);
    positions.set(node.id, { x: filePos.x + 160, y: filePos.y + 40 + count * 34 });
  });

  return nodes.map((node) => {
    const pos = positions.get(node.id) ?? { x: 100, y: 100 };
    return toReactFlowNode(node, pos);
  });
}
