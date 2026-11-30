import type { DirectoryEntry } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { IconCode, IconFolder } from "@/components/Icon";
import { useCallback, useEffect, useState } from "react";

interface RepoTreeProps {
  repositoryPath: string;
  onSelectFile: (relativePath: string) => void;
}

interface TreeNode {
  entries: DirectoryEntry[];
  loaded: boolean;
  loading: boolean;
  expanded: boolean;
}

export function RepoTree({ repositoryPath, onSelectFile }: RepoTreeProps) {
  const [nodes, setNodes] = useState<Map<string, TreeNode>>(new Map());
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  useEffect(() => {
    setNodes(new Map());
    setSelectedPath(null);
    loadChildren("", repositoryPath);
  }, [repositoryPath]);

  const loadChildren = useCallback(async (relativeDir: string, path: string) => {
    const key = relativeDir;
    setNodes((prev) => {
      const next = new Map(prev);
      next.set(key, {
        ...(prev.get(key) ?? {
          entries: [],
          loaded: false,
          loading: false,
          expanded: true,
        }),
        loading: true,
      });
      return next;
    });

    try {
      const result = await bridge.readDirectory(path, relativeDir);
      if (result.ok) {
        setNodes((prev) => {
          const next = new Map(prev);
          next.set(key, {
            ...(prev.get(key) ?? {
              entries: [],
              loaded: false,
              loading: false,
              expanded: true,
            }),
            entries: result.data,
            loaded: true,
            loading: false,
          });
          return next;
        });
      }
    } catch {
      setNodes((prev) => {
        const next = new Map(prev);
        next.set(key, {
          ...(prev.get(key) ?? {
            entries: [],
            loaded: false,
            loading: false,
            expanded: true,
          }),
          loading: false,
        });
        return next;
      });
    }
  }, []);

  const toggleDirectory = useCallback(
    (relativeDir: string, path: string) => {
      setNodes((prev) => {
        const next = new Map(prev);
        const node = next.get(relativeDir);
        if (!node) return next;
        const expanded = !node.expanded;
        next.set(relativeDir, { ...node, expanded });
        if (expanded && !node.loaded) {
          loadChildren(relativeDir, path);
        }
        return next;
      });
    },
    [loadChildren],
  );

  const selectFile = (relativePath: string) => {
    setSelectedPath(relativePath);
    onSelectFile(relativePath);
  };

  return (
    <div className="repository-tree">
      <ul className="repository-tree-list">{renderChildren("", repositoryPath)}</ul>
    </div>
  );

  function renderChildren(relativeDir: string, path: string) {
    const node = nodes.get(relativeDir);
    if (!node) return null;

    return node.entries.map((entry) => {
      if (entry.kind === "directory") {
        const dirPath = entry.path;
        const isExpanded = node.expanded;
        const childNode = nodes.get(dirPath);
        const childrenLoaded = childNode?.loaded;
        const childrenLoading = childNode?.loading;
        const children = childNode?.entries;

        return (
          <li key={dirPath} className="repository-tree-item directory">
            <button
              type="button"
              aria-label={isExpanded ? "Collapse" : "Expand"}
              aria-expanded={isExpanded}
              className="repository-tree-expander"
              onClick={() => toggleDirectory(dirPath, path)}
            >
              {isExpanded ? "▾" : "▸"}
            </button>
            <span
              className="repository-tree-item-label repository-tree-item-directory"
              onClick={() => toggleDirectory(dirPath, path)}
            >
              <IconFolder className="repository-tree-item-icon" />
              {entry.name}
            </span>
            {isExpanded && childrenLoaded !== false && (
              <ul className="repository-tree-children">
                {childrenLoading ? (
                  <li className="repository-tree-empty">Loading&hellip;</li>
                ) : children ? (
                  renderChildren(dirPath, path)
                ) : null}
              </ul>
            )}
          </li>
        );
      }

      return (
        <li
          key={entry.path}
          className={`repository-tree-item file ${
            selectedPath === entry.path ? "repository-tree-item-selected" : ""
          }`}
          onClick={() => selectFile(entry.path)}
          role="option"
          aria-selected={selectedPath === entry.path}
        >
          <IconCode className="repository-tree-item-icon" />
          <span className="repository-tree-item-label">{entry.name}</span>
        </li>
      );
    });
  }
}
