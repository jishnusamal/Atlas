import type { FileContent } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { useCallback, useEffect, useRef, useState } from "react";

const MAX_DISPLAY_BYTES = 5 * 1024 * 1024; // 5 MiB

interface SourceViewerProps {
  repositoryPath: string;
  relativePath: string | null;
  line?: number;
}

export function SourceViewer({ repositoryPath, relativePath, line }: SourceViewerProps) {
  const [content, setContent] = useState<FileContent | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sourceRef = useRef<HTMLPreElement | null>(null);

  const loadFile = useCallback(async (path: string, relative: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setBusy(true);
    setSelectedLine(null);
    try {
      const result = await bridge.readFile(path, relative);
      if (controller.signal.aborted) return;
      if (result.ok) {
        setContent(result.data);
      } else {
        setError(result.error);
      }
    } catch {
      if (controller.signal.aborted) return;
      setError({
        code: "read_error",
        message: "Unable to read this file.",
      });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

  useEffect(() => {
    setContent(null);
    setError(null);
    setSelectedLine(null);
    if (!relativePath || !repositoryPath) return;
    loadFile(repositoryPath, relativePath);
    return () => {
      abortRef.current?.abort();
    };
  }, [repositoryPath, relativePath, loadFile]);

  useEffect(() => {
    if (line == null || !content || !sourceRef.current) return;
    setSelectedLine(line);
    const el = sourceRef.current.querySelector(".src-line-selected");
    el?.scrollIntoView({ block: "center" });
  }, [line, content]);

  if (!relativePath) {
    return (
      <div className="repository-viewer-placeholder">
        Select a file from the tree to view its source.
      </div>
    );
  }

  if (error) {
    return (
      <div className="repository-viewer-error">
        <div style={{ fontWeight: 600, marginBottom: 6 }}>{error.code}</div>
        <div>{error.message}</div>
      </div>
    );
  }

  if (busy && !content) {
    return <div className="repository-viewer-placeholder">Loading {relativePath}&hellip;</div>;
  }

  if (!content) {
    return <div className="repository-viewer-placeholder">No file selected.</div>;
  }

  const language = content.language;
  const highlighted = highlight(content.contents, language);
  const lines = highlighted.split("\n");

  return (
    <div className="repository-viewer">
      {content.truncated && (
        <div className="repository-viewer-truncated">
          File is larger than 5 MiB and has been truncated. Only the first
          {MAX_DISPLAY_BYTES} bytes are shown.
        </div>
      )}
      <div className="source-language-badge">{language}</div>
      <pre className="repository-viewer-source" ref={sourceRef}>
        {lines.map((lineHtml, index) => {
          const lineNumber = index + 1;
          const isSelected = selectedLine !== null && lineNumber === selectedLine;
          return (
            <div
              key={index}
              className={`src-line${isSelected ? " src-line-selected" : ""}`}
              dangerouslySetInnerHTML={{ __html: lineHtml }}
            />
          );
        })}
      </pre>
    </div>
  );
}

function highlight(code: string, language: string): string {
  // Escape HTML, then apply lightweight syntax highlighting for TS/TSX/JS.
  const escaped = escapeHtml(code);
  const lang = normalizeLanguage(language);

  if (lang === "typescript" || lang === "tsx" || lang === "javascript" || lang === "jsx") {
    return highlightTsJs(escaped);
  }

  return `<pre>${escaped}</pre>`;
}

function normalizeLanguage(language: string): string {
  const lower = language.toLowerCase();
  if (lower.includes("tsx")) return "tsx";
  if (lower.includes("ts")) return "typescript";
  if (lower.includes("jsx")) return "jsx";
  if (lower.includes("js")) return "javascript";
  return lower;
}

function highlightTsJs(code: string): string {
  // Lightweight, dependency-free syntax highlighting for TypeScript/JavaScript.
  // Covers keywords, strings, comments, numbers, and types.
  return code
    .replace(
      /\b(abstract|as|asserts|async|await|break|case|catch|class|const|constructor|continue|debugger|default|delete|do|else|enum|export|extends|finally|for|from|function|get|if|implements|import|in|instanceof|interface|is|keyof|let|new|null|of|package|private|protected|public|readonly|return|require|set|static|super|switch|this|throw|try|type|typeof|var|void|while|with|yield)\b/g,
      '<span class="src-keyword">$1</span>',
    )
    .replace(
      /\b(string|number|boolean|bigint|symbol|undefined|object|any|unknown|never|void|null|Array|Promise|Readonly|Partial|Required|Pick|Record|Exclude|Extract|Omit|NonNullable|Parameters|ConstructorParameters|ReturnType|InstanceType|ThisType)\b/g,
      '<span class="src-type">$1</span>',
    )
    .replace(/(`[^`]*`)/g, '<span class="src-string">$1</span>')
    .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, '<span class="src-string">$1</span>')
    .replace(/(\/\/[^\n]*)/g, '<span class="src-comment">$1</span>')
    .replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="src-comment">$1</span>')
    .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="src-number">$1</span>');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
