import type { DependencyGraph, FileContent, GraphEdge, SymbolRow } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { RepoTree } from "@/components/RepoTree";
import { SourceViewer } from "@/components/SourceViewer";
import { useApp } from "@/app/AppContext";
import { useCallback, useEffect, useRef, useState } from "react";

const FILE_TYPE_FILTERS: { label: string; value: string }[] = [
  { label: "All types", value: "" },
  { label: "TypeScript (.ts)", value: ".ts" },
  { label: "TypeScript JSX (.tsx)", value: ".tsx" },
  { label: "JavaScript (.js)", value: ".js" },
  { label: "JavaScript JSX (.jsx)", value: ".jsx" },
  { label: "Other", value: "other" },
];

interface Tab {
  relativePath: string;
}

export function Explorer() {
  const { repositoryPath, selectedLocation, setSelectedLocation } = useApp();
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<Tab[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [fileTypeFilter, setFileTypeFilter] = useState("");
  const [searchResults, setSearchResults] = useState<string[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [fileSymbols, setFileSymbols] = useState<SymbolRow[]>([]);
  const [symbolsLoading, setSymbolsLoading] = useState(false);
  const [fileContent, setFileContent] = useState<FileContent | null>(null);
  const [contentLoading, setContentLoading] = useState(false);
  const [graph, setGraph] = useState<DependencyGraph | null>(null);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeRelative = activeTab ?? selectedLocation?.relativePath ?? selectedFile ?? null;

  const activeFile = activeRelative
    ? (openTabs.find((t) => t.relativePath === activeRelative) ?? { relativePath: activeRelative })
    : null;

  const fileId = `file:${activeRelative ?? ""}`;
  const inDeps = graph ? graph.edges.filter((e) => e.target === fileId) : [];
  const outDeps = graph ? graph.edges.filter((e) => e.source === fileId) : [];

  const loadFileSymbols = useCallback(
    async (relativePath: string) => {
      if (!repositoryPath || !relativePath) return;
      setSymbolsLoading(true);
      setFileSymbols([]);
      const result = await bridge.getSymbols(repositoryPath, relativePath);
      if (result.ok) {
        setFileSymbols(result.data);
      }
      setSymbolsLoading(false);
    },
    [repositoryPath],
  );

  const loadFileContent = useCallback(
    async (relativePath: string) => {
      if (!repositoryPath || !relativePath) return;
      setContentLoading(true);
      setFileContent(null);
      const result = await bridge.readFile(repositoryPath, relativePath);
      if (result.ok) {
        setFileContent(result.data);
      }
      setContentLoading(false);
    },
    [repositoryPath],
  );

  const loadGraph = useCallback(async () => {
    if (!repositoryPath) return;
    const result = await bridge.getDependencyGraph(repositoryPath);
    if (result.ok) {
      setGraph(result.data);
    }
  }, [repositoryPath]);

  useEffect(() => {
    if (activeRelative) {
      loadFileSymbols(activeRelative);
      loadFileContent(activeRelative);
    }
  }, [activeRelative, loadFileSymbols, loadFileContent]);

  useEffect(() => {
    loadGraph();
  }, [repositoryPath, loadGraph]);

  const handleSearchChange = useCallback(
    (next: string) => {
      setFileQuery(next);
      if (searchRef.current) clearTimeout(searchRef.current);
      searchRef.current = setTimeout(async () => {
        if (!repositoryPath) return;
        const trimmed = next.trim();
        if (!trimmed) {
          setSearchResults([]);
          return;
        }
        setSearchLoading(true);
        const result = await bridge.searchFiles(repositoryPath, trimmed, 50);
        setSearchLoading(false);
        if (result.ok) {
          setSearchResults(result.data);
        }
      }, 150);
    },
    [repositoryPath],
  );

  const handleSelectFile = useCallback(
    (relativePath: string) => {
      setSelectedFile(relativePath);
      setSelectedLocation(null);
      setActiveTab(null);
      const exists = openTabs.some((t) => t.relativePath === relativePath);
      if (!exists) {
        setOpenTabs((prev) => [...prev, { relativePath }]);
      }
      setActiveTab(relativePath);
    },
    [openTabs, setSelectedLocation, setActiveTab],
  );

  const handleOpenTab = useCallback(
    (relativePath: string) => {
      setSelectedFile(null);
      setSelectedLocation(null);
      setActiveTab(relativePath);
    },
    [setSelectedLocation, setActiveTab],
  );

  const handleCloseTab = useCallback(
    (relativePath: string, event: React.MouseEvent) => {
      event.stopPropagation();
      setOpenTabs((prev) => prev.filter((t) => t.relativePath !== relativePath));
      if (activeTab === relativePath) {
        const remaining = openTabs.filter((t) => t.relativePath !== relativePath);
        setActiveTab(remaining.length > 0 ? remaining[0].relativePath : null);
        setSelectedFile(null);
      }
    },
    [openTabs, activeTab, setActiveTab],
  );

  const matchesType = (filePath: string): boolean => {
    if (!fileTypeFilter) return true;
    if (fileTypeFilter === "other") {
      return !FILE_TYPE_FILTERS.some((f) => f.value && filePath.endsWith(f.value));
    }
    return filePath.endsWith(fileTypeFilter);
  };

  const filteredResults = searchResults.filter((p) => matchesType(p));

  if (!repositoryPath) {
    return (
      <div className="explorer">
        <h1 className="explorer-title">Explorer</h1>
        <p className="explorer-sub">Open a repository to browse its structure and source files.</p>
      </div>
    );
  }

  return (
    <div className="explorer">
      <div className="explorer-shell">
        {/* Left panel: directory tree + file search */}
        <aside className="explorer-left">
          <div className="explorer-left-header">
            <h2 className="explorer-left-title">Repository</h2>
          </div>
          <Panel title="File search">
            <div className="explorer-search">
              <input
                className="explorer-search-input"
                placeholder="Search files&hellip;"
                value={fileQuery}
                onChange={(event) => handleSearchChange(event.target.value)}
              />
              {searchLoading && <span className="spinner" />}
            </div>
            <div className="explorer-type-filters">
              {FILE_TYPE_FILTERS.map((filter) => (
                <label
                  key={filter.value}
                  className={`explorer-type-chip ${
                    fileTypeFilter === filter.value ? "explorer-type-chip-active" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="file-type"
                    checked={fileTypeFilter === filter.value}
                    onChange={() => setFileTypeFilter(filter.value)}
                  />
                  {filter.label}
                </label>
              ))}
            </div>
            {searchLoading && !fileQuery && <p className="muted">Loading files&hellip;</p>}
            {!searchLoading && fileQuery && filteredResults.length === 0 && (
              <p className="muted">No files match.</p>
            )}
            {!searchLoading && fileQuery && filteredResults.length > 0 && (
              <ul className="explorer-search-list">
                {filteredResults.map((filePath) => (
                  <li
                    key={filePath}
                    className="explorer-search-item"
                    onClick={() => handleSelectFile(filePath)}
                  >
                    {filePath}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Directory tree">
            <RepoTree repositoryPath={repositoryPath} onSelectFile={handleSelectFile} />
          </Panel>
        </aside>

        {/* Central workspace: tabs + source viewer */}
        <section className="explorer-center">
          <div className="explorer-tabs">
            {openTabs.map((tab) => {
              const active = activeTab === tab.relativePath;
              return (
                <div
                  key={tab.relativePath}
                  className={`explorer-tab ${active ? "explorer-tab-active" : ""}`}
                >
                  <button
                    className="explorer-tab-label"
                    onClick={() => handleOpenTab(tab.relativePath)}
                    title={tab.relativePath}
                  >
                    {tab.relativePath.split("/").pop() ?? tab.relativePath}
                  </button>
                  <button
                    className="explorer-tab-close"
                    onClick={(event) => handleCloseTab(tab.relativePath, event)}
                    aria-label={`Close ${tab.relativePath}`}
                  >
                    &times;
                  </button>
                </div>
              );
            })}
          </div>
          <div className="explorer-viewer">
            {activeFile ? (
              <SourceViewer
                repositoryPath={repositoryPath}
                relativePath={activeFile.relativePath}
                line={selectedLocation?.line}
              />
            ) : (
              <div className="explorer-viewer-placeholder">
                Select a file from the tree or search results to view its source.
              </div>
            )}
          </div>
        </section>

        {/* Right contextual panel: file metadata */}
        {activeFile && (
          <aside className="explorer-right">
            <FileMetaPanel
              relativePath={activeFile.relativePath}
              symbols={fileSymbols}
              symbolsLoading={symbolsLoading}
              fileContent={fileContent}
              contentLoading={contentLoading}
              inDeps={inDeps}
              outDeps={outDeps}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

function FileMetaPanel({
  relativePath,
  symbols,
  symbolsLoading,
  fileContent,
  contentLoading,
  inDeps,
  outDeps,
}: {
  relativePath: string;
  symbols: SymbolRow[];
  symbolsLoading: boolean;
  fileContent: FileContent | null;
  contentLoading: boolean;
  inDeps: GraphEdge[];
  outDeps: GraphEdge[];
}) {
  const imports = symbols.filter((s) => s.kind === "import");
  const exports = symbols.filter((s) => s.kind === "export");
  const functions = symbols.filter((s) => s.kind === "function");
  const classes = symbols.filter((s) => s.kind === "class");
  const interfaces = symbols.filter((s) => s.kind === "interface");

  const sizeBytes = fileContent?.contents.length ?? 0;
  const lineCount = fileContent?.contents.split("\n").length ?? 0;
  const language = fileContent?.language;

  return (
    <Panel title="File details">
      <div className="file-meta">
        <div className="file-meta-item">
          <div className="file-meta-label">Path</div>
          <div className="file-meta-value file-meta-path" title={relativePath}>
            {relativePath}
          </div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Language</div>
          <div className="file-meta-value">{language ?? "TypeScript"}</div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Size</div>
          <div className="file-meta-value">{formatBytes(sizeBytes)}</div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Lines</div>
          <div className="file-meta-value">{lineCount.toLocaleString()}</div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Symbols</div>
          <div className="file-meta-value">{symbols.length}</div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Imports</div>
          <div className="file-meta-value">{imports.length}</div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Exports</div>
          <div className="file-meta-value">{exports.length}</div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Incoming deps</div>
          <div className="file-meta-value">{inDeps.length}</div>
        </div>
        <div className="file-meta-item">
          <div className="file-meta-label">Outgoing deps</div>
          <div className="file-meta-value">{outDeps.length}</div>
        </div>
      </div>

      <div className="file-meta-section">
        <h3 className="file-meta-section-title">Symbols in file</h3>
        {symbolsLoading ? (
          <p className="muted">Loading symbols&hellip;</p>
        ) : symbols.length === 0 ? (
          <p className="muted">No symbols detected in this file.</p>
        ) : (
          <ul className="file-meta-symbol-list">
            {symbols.map((symbol) => (
              <li key={`${symbol.startLine}:${symbol.name}`} className="file-meta-symbol-item">
                <span className="file-meta-symbol-kind">{symbol.kind}</span>
                <span className="file-meta-symbol-name">{symbol.name}</span>
                <span className="file-meta-symbol-line">L{symbol.startLine}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="file-meta-section">
        <h3 className="file-meta-section-title">Imports</h3>
        {imports.length === 0 ? (
          <p className="muted">No imports.</p>
        ) : (
          <ul className="file-meta-symbol-list">
            {imports.map((symbol) => (
              <li key={symbol.name} className="file-meta-symbol-item">
                {symbol.name}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="file-meta-section">
        <h3 className="file-meta-section-title">Exports</h3>
        {exports.length === 0 ? (
          <p className="muted">No exports.</p>
        ) : (
          <ul className="file-meta-symbol-list">
            {exports.map((symbol) => (
              <li key={symbol.name} className="file-meta-symbol-item">
                {symbol.name}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="file-meta-section">
        <h3 className="file-meta-section-title">Functions</h3>
        {functions.length === 0 ? (
          <p className="muted">No functions.</p>
        ) : (
          <ul className="file-meta-symbol-list">
            {functions.map((symbol) => (
              <li key={symbol.name} className="file-meta-symbol-item">
                {symbol.name}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="file-meta-section">
        <h3 className="file-meta-section-title">Classes &amp; interfaces</h3>
        {classes.length === 0 && interfaces.length === 0 ? (
          <p className="muted">No classes or interfaces.</p>
        ) : (
          <ul className="file-meta-symbol-list">
            {[...classes, ...interfaces].map((symbol) => (
              <li key={symbol.name} className="file-meta-symbol-item">
                {symbol.name}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="file-meta-section">
        <h3 className="file-meta-section-title">Incoming dependencies</h3>
        {contentLoading ? (
          <p className="muted">Loading graph&hellip;</p>
        ) : inDeps.length === 0 ? (
          <p className="muted">No incoming dependencies.</p>
        ) : (
          <ul className="file-meta-symbol-list">
            {inDeps.map((edge) => (
              <li key={edge.id} className="file-meta-symbol-item">
                {edge.source}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="file-meta-section">
        <h3 className="file-meta-section-title">Outgoing dependencies</h3>
        {contentLoading ? (
          <p className="muted">Loading graph&hellip;</p>
        ) : outDeps.length === 0 ? (
          <p className="muted">No outgoing dependencies.</p>
        ) : (
          <ul className="file-meta-symbol-list">
            {outDeps.map((edge) => (
              <li key={edge.id} className="file-meta-symbol-item">
                {edge.target}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}
