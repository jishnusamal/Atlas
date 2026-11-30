import type { RepoInfo } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { takePendingRepository } from "@/lib/recent-repos";
import { useCallback, useEffect, useState } from "react";
import { RepoHeader } from "@/app/views/RepoHeader";
import { RepoTree } from "@/components/RepoTree";
import { SourceViewer } from "@/components/SourceViewer";

export function Repository() {
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [repositoryPath, setRepositoryPath] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);

  const openRepository = useCallback(async (path: string) => {
    setError(null);
    setBusy(true);
    try {
      const result = await bridge.openRepository(path);
      if (result.ok) {
        setInfo(result.data);
        setRepositoryPath(path);
        setSelectedFile(null);
      } else {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const pending = takePendingRepository();
    if (pending) {
      openRepository(pending);
    }
  }, [openRepository]);

  const handlePickAndOpen = async () => {
    setError(null);
    const picked = await bridge.pickDirectory();
    if (!picked.ok) {
      setError(picked.error);
      return;
    }
    if (picked.data) {
      await openRepository(picked.data);
    }
  };

  if (busy && !info) {
    return <div className="repository-view-placeholder">Opening repository&hellip;</div>;
  }

  if (error) {
    return <div className="alert alert-error">{error.message}</div>;
  }

  if (!info) {
    return (
      <div className="repository-view-placeholder">
        <p>No repository open. Choose a folder to browse its contents.</p>
        <button className="button button-primary" onClick={handlePickAndOpen} disabled={busy}>
          {busy ? "Opening&hellip;" : "Choose folder&hellip;"}
        </button>
      </div>
    );
  }

  return (
    <div className="repository-view">
      <RepoHeader info={info} />
      <RepoTree repositoryPath={repositoryPath} onSelectFile={setSelectedFile} />
      <SourceViewer repositoryPath={repositoryPath} relativePath={selectedFile} />
    </div>
  );
}
