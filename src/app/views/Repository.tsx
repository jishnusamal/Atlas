import type { RepoInfo } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { takePendingRepository } from "@/lib/recent-repos";
import { useCallback, useEffect, useState } from "react";
import { RepoHeader } from "@/app/views/RepoHeader";
import { RepoTree } from "@/components/RepoTree";
import { SourceViewer } from "@/components/SourceViewer";
import { useApp } from "@/app/AppContext";

export function Repository() {
  const { selectedLocation, setSelectedLocation } = useApp();
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [repositoryPath, setRepositoryPath] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);

  const openRepository = useCallback(
    async (path: string) => {
      setError(null);
      setBusy(true);
      setSelectedLocation(null);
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
    },
    [setSelectedLocation],
  );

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

  const onSelectFile = useCallback(
    (relativePath: string) => {
      setSelectedFile(relativePath);
      setSelectedLocation(null);
    },
    [setSelectedLocation],
  );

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
      <RepoTree repositoryPath={repositoryPath} onSelectFile={onSelectFile} />
      <SourceViewer
        repositoryPath={repositoryPath}
        relativePath={selectedLocation?.relativePath ?? selectedFile ?? null}
        line={selectedLocation?.line ?? undefined}
      />
    </div>
  );
}
