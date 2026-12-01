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

export function Graph() {
  const { setSelectedLocation, setActiveView } = useApp();
  const [repoPath, setRepoPath] = useState("");
  const [status, setStatus] = useState<{
    status: string;
    filesIndexed: number;
    symbolsCount: number;
  } | null>(null);
  const [graph, setGraph] = useState<DependencyGraph | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [indexing, setIndexing] = useState(false);

  console.log(
    "[Graph] component render repoPath=",
    repoPath,
    "graph=",
    graph ? `${graph.nodes.length} nodes, ${graph.edges.length} edges` : null,
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [nodeKindFilter, setNodeKindFilter] = useState<"all" | "repository" | "file" | "symbol">(
    "all",
  );
  const [resolutionFilter, setResolutionFilter] = useState<
    "all" | "resolved" | "ambiguous" | "unresolved"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");

  const reactFlowInstance = useRef<ReturnType<typeof useReactFlow> | null>(null);

  const loadStatus = useCallback(async () => {
    console.log("[Graph] loadStatus called repoPath=", repoPath);
    if (!repoPath) return;
    const result = await bridge.getIndexStatus(repoPath);
    const ok = result.ok;
    const data = result.ok ? result.data : undefined;
    const err = result.ok ? undefined : result.error;
    console.log("[Graph] getIndexStatus result=", { ok, error: err, data });
    if (ok) setStatus(data ?? null);
    else setError(err!);
  }, [repoPath]);

  const loadGraph = useCallback(async () => {
    console.log("[Graph] loadGraph called repoPath=", repoPath);
    if (!repoPath) {
      setGraph(null);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await bridge.getDependencyGraph(repoPath);
    const ok = result.ok;
    const data = result.ok ? result.data : undefined;
    const err = result.ok ? undefined : result.error;
    console.log("[Graph] getDependencyGraph result=", {
      ok,
      error: err,
      nodeCount: data?.nodes.length,
      edgeCount: data?.edges.length,
      cycleCount: data?.cycles.length,
    });
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      setGraph(null);
      return;
    }
    setGraph(result.data);
    setSelectedNodeId(null);
    setFocused(false);
  }, [repoPath]);

  useEffect(() => {
    loadStatus();
    loadGraph();
  }, [repoPath, loadStatus, loadGraph]);

  const handleIndex = useCallback(async () => {
    if (!repoPath) return;
    setError(null);
    setIndexing(true);
    const result = await bridge.indexRepository(repoPath);
    setIndexing(false);
    if (result.ok) {
      loadStatus();
      loadGraph();
    } else {
      setError(result.error);
    }
  }, [repoPath, loadStatus, loadGraph]);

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

    // Repository root is always visible.
    candidates.add(REPO_NODE_ID);

    // Node kind filter.
    if (nodeKindFilter !== "all") {
      candidates = new Set(
        [...candidates].filter((id) => {
          const node = byId.get(id);
          return node?.data.kind === nodeKindFilter || id === REPO_NODE_ID;
        }),
      );
    }

    // Search filter.
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      candidates = new Set(
        [...candidates].filter((id) => {
          const node = byId.get(id);
          return node?.data.label.toLowerCase().includes(q);
        }),
      );
    }

    // Focus: keep selected node + its direct neighbors.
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
      if (resolutionFilter !== "all" && edge.resolution !== resolutionFilter) return false;
      return true;
    });
  }, [graph, visibleNodeIds, resolutionFilter]);

  useEffect(() => {
    const visibleCount = reactFlowNodes.filter((n) => visibleNodeIds.has(n.id)).length;
    console.log(
      "[Graph] rendering ReactFlow visibleNodes=",
      visibleCount,
      "visibleEdges=",
      visibleEdges.length,
    );
  }, [graph, visibleEdges, visibleNodeIds, reactFlowNodes]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId || !graph) return null;
    return graph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [selectedNodeId, graph]);

  const nodeEdges = useMemo(() => {
    if (!selectedNodeId || !graph) return [];
    return graph.edges.filter((e) => e.source === selectedNodeId || e.target === selectedNodeId);
  }, [selectedNodeId, graph]);

  const onInit = useCallback((instance: ReturnType<typeof useReactFlow>) => {
    reactFlowInstance.current = instance;
    instance.fitView();
  }, []);

  const handleFitView = useCallback(() => {
    reactFlowInstance.current?.fitView();
  }, []);

  const handleOpenSource = useCallback(() => {
    if (!selectedNode) return;
    const filePath = selectedNode.filePath;
    if (!filePath) return;
    setSelectedLocation({
      repositoryPath: repoPath,
      relativePath: filePath,
      line: selectedNode.startLine ?? 1,
    });
    setActiveView("repository");
  }, [selectedNode, repoPath, setSelectedLocation, setActiveView]);

  const handleToggleFocus = useCallback(() => {
    setFocused((prev) => !prev);
    if (!focused) setSelectedNodeId(selectedNodeId);
  }, [focused, selectedNodeId]);

  const handleClearFocus = useCallback(() => {
    setFocused(false);
    setSelectedNodeId(null);
  }, []);

  if (!repoPath) {
    return (
      <div className="graph">
        <h1 className="graph-title">Dependency Graph</h1>
        <p className="graph-sub">
          Navigate the resolved module dependency graph for an indexed TypeScript repository.
        </p>
        <Panel title="Index a repository">
          <div className="graph-toolbar">
            <input
              className="graph-input"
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
          <p className="muted">Index a repository to build and explore its dependency graph.</p>
        </Panel>
      </div>
    );
  }

  const indexed = status?.status === "complete";

  if (!indexed && !indexing && !graph) {
    return (
      <div className="graph">
        <h1 className="graph-title">Dependency Graph</h1>
        <Panel title="Index a repository">
          <div className="graph-toolbar">
            <input
              className="graph-input"
              placeholder="Repository root path (e.g. /Users/you/project)"
              value={repoPath}
              onChange={(event) => setRepoPath(event.target.value)}
            />
            <button className="button" disabled={indexing || !repoPath} onClick={handleIndex}>
              {indexing ? "Indexing&hellip;" : "Index"}
            </button>
          </div>
          <p className="muted">No index yet for this repository. Index it to build the graph.</p>
        </Panel>
      </div>
    );
  }

  const resolvedCount = graph?.edges.filter((e) => e.resolution === "resolved").length ?? 0;
  const ambiguousCount = graph?.edges.filter((e) => e.resolution === "ambiguous").length ?? 0;
  const unresolvedCount = graph?.edges.filter((e) => e.resolution === "unresolved").length ?? 0;
  const cycleCount = graph?.cycles.length ?? 0;

  return (
    <div className="graph">
      <div className="graph-header">
        <h1 className="graph-title">Dependency Graph</h1>
        <div className="graph-summary">
          <span>{graph?.nodes.length ?? 0} nodes</span>
          <span>{graph?.edges.length ?? 0} edges</span>
          <span>
            {cycleCount} cycle{s(cycleCount)}
          </span>
        </div>
      </div>

      {error && (
        <p className="error">
          {error.code}: {error.message}
        </p>
      )}

      <Panel title="Controls">
        <div className="graph-toolbar">
          <input
            className="graph-input"
            placeholder="Repository root path"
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
          <button className="button button-secondary" onClick={handleFitView} disabled={loading}>
            Fit view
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
        <div className="graph-filters">
          <label>
            <span>Node kind</span>
            <select
              className="graph-input"
              value={nodeKindFilter}
              onChange={(event) => setNodeKindFilter(event.target.value as typeof nodeKindFilter)}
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
              className="graph-input"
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
            <span>Search</span>
            <input
              className="graph-input"
              placeholder="Search nodes by name"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </label>
        </div>
        <div className="graph-legend">
          <span className="legend-item">
            <span className="legend-dot resolved" /> resolved
          </span>
          <span className="legend-item">
            <span className="legend-dot ambiguous" /> ambiguous
          </span>
          <span className="legend-item">
            <span className="legend-dot unresolved" /> unresolved
          </span>
          <span className="legend-item">
            <span className="legend-dot cycle" /> cycle
          </span>
          <span className="legend-item">
            <span className="legend-count">
              {resolvedCount} resolved &bull; {ambiguousCount} ambiguous &bull; {unresolvedCount}{" "}
              unresolved
            </span>
          </span>
        </div>
        {loading && <p className="muted">Building graph&hellip;</p>}
      </Panel>

      <div className="graph-surface">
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

      {selectedNode && (
        <Panel title="Node details">
          <dl className="kv">
            <div className="kv-row">
              <dt>Id</dt>
              <dd>{selectedNode.id}</dd>
            </div>
            <div className="kv-row">
              <dt>Kind</dt>
              <dd>{selectedNode.kind}</dd>
            </div>
            <div className="kv-row">
              <dt>Label</dt>
              <dd>{selectedNode.label}</dd>
            </div>
            {selectedNode.filePath && (
              <div className="kv-row">
                <dt>File</dt>
                <dd>{selectedNode.filePath}</dd>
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
          <div className="graph-note">
            Edge styles encode resolution certainty: solid = resolved, dashed = ambiguous, dotted =
            unresolved (not a guaranteed dependency). Red edges belong to a detected circular
            dependency.
          </div>
          <div className="graph-actions">
            <button
              className="button"
              onClick={handleToggleFocus}
              disabled={!selectedNode.filePath}
            >
              {focused ? "Show full graph" : "Focus neighborhood"}
            </button>
            <button className="button button-secondary" onClick={handleClearFocus}>
              Clear selection
            </button>
            {selectedNode.filePath && (
              <button className="button" onClick={handleOpenSource}>
                Open source
              </button>
            )}
          </div>
        </Panel>
      )}

      {cycleCount > 0 && (
        <Panel title="Circular dependencies">
          <p className="muted">
            The following dependency cycles were detected. Edges taking part in a cycle are
            highlighted in red.
          </p>
          <ul className="graph-cycle-list">
            {graph?.cycles.map((cycle, index) => (
              <li key={index} className="graph-cycle-item">
                {cycle.join(" &rarr; ")}
              </li>
            ))}
          </ul>
        </Panel>
      )}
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

  // Files in a vertical column to the right of the repository (dependency flow).
  fileNodes.forEach((node, index) => {
    positions.set(node.id, { x: 620, y: 100 + index * 150 });
  });

  // Symbols stacked below their owning file.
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
