import type { AppInfo } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useEffect, useState } from "react";

const PERMISSIONS = [
  {
    id: "core:default",
    label: "Core IPC defaults",
    description: "Window management, app information, and basic dialogs.",
  },
  {
    id: "dialog:allow-open",
    label: "Folder selection",
    description: "Lets the user pick a local folder to analyse. No files are opened or modified.",
  },
  {
    id: "log:default",
    label: "Log forwarding",
    description: "Frontend log events are forwarded to the Rust logger (stdout and log directory).",
  },
];

export function Settings() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const result = await bridge.getAppInfo();
      if (mounted) {
        if (result.ok) setInfo(result.data);
        else setError(result.error);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="settings">
      <Panel title="Application">
        {info ? (
          <dl className="kv">
            <div className="kv-row">
              <dt>Name</dt>
              <dd>{info.name}</dd>
            </div>
            <div className="kv-row">
              <dt>Version</dt>
              <dd>{info.version}</dd>
            </div>
            <div className="kv-row">
              <dt>Identifier</dt>
              <dd>{info.identifier}</dd>
            </div>
            <div className="kv-row">
              <dt>Platform</dt>
              <dd>{info.platform}</dd>
            </div>
            <div className="kv-row">
              <dt>Engine version</dt>
              <dd>{info.engine_version}</dd>
            </div>
            {info.log_directory && (
              <div className="kv-row">
                <dt>Log directory</dt>
                <dd>{info.log_directory}</dd>
              </div>
            )}
          </dl>
        ) : error ? (
          <p className="error">{error.message}</p>
        ) : (
          <p className="muted">Loading&hellip;</p>
        )}
      </Panel>

      <Panel title="Permissions">
        <p className="muted">
          Only the permissions below are granted. There is no shell access, no network access, and
          no arbitrary file system access.
        </p>
        <table className="perm-table">
          <thead>
            <tr>
              <th>Permission</th>
              <th>What it allows</th>
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((permission) => (
              <tr key={permission.id}>
                <td>{permission.label}</td>
                <td>{permission.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Panel title="Logging">
        <p className="muted">
          Backend logs write to stdout and the platform log directory. Frontend log events are
          forwarded through Tauri IPC. All logs stay on your machine.
        </p>
      </Panel>
    </div>
  );
}
