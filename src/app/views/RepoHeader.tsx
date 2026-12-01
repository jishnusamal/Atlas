import type { RepoInfo } from "@/lib/tauri/types";

interface RepoHeaderProps {
  info: RepoInfo;
}

export function RepoHeader({ info }: RepoHeaderProps) {
  const branchLabel = info.branch ?? "detached";

  return (
    <section className="panel repository-header">
      <h1 className="repository-header-title">{info.name}</h1>
      <div className="repository-header-sub">{info.root}</div>
      <div className="repository-header-meta">
        <span className="repository-header-meta-item">
          {info.isGitRepo ? "Git &middot; " : "Not a Git repo &middot; "}
          {branchLabel}
        </span>
        <span className="repository-header-meta-item">
          {info.fileCount.toLocaleString()} files
        </span>
        <span className="repository-header-meta-item">
          {info.directoryCount.toLocaleString()} directories
        </span>
        <span className="repository-header-meta-item">{formatBytes(info.totalBytes)}</span>
      </div>
    </section>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}
