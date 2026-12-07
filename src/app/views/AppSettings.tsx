import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useCallback, useEffect, useState } from "react";

export function AppSettings() {
  const [appInfo, setAppInfo] = useState<{
    name: string;
    version: string;
    identifier: string;
    platform: string;
    engine_version: string;
    log_directory: string | null;
  } | null>(null);
  const [theme, setTheme] = useState("dark");
  const [checking, setChecking] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

  const loadAppInfo = useCallback(async () => {
    const result = await bridge.getAppInfo();
    if (result.ok) {
      setAppInfo(result.data);
    }
  }, []);

  useEffect(() => {
    loadAppInfo();
  }, [loadAppInfo]);

  const handleCheckUpdates = async () => {
    setChecking(true);
    setUpdateMessage(null);
    // No update service is wired up in the local-first desktop app.
    await new Promise((resolve) => setTimeout(resolve, 800));
    setChecking(false);
    setUpdateMessage("No update service configured. Check the project repository for releases.");
  };

  return (
    <div className="settings">
      <h1 className="settings-title">Application settings</h1>
      <p className="settings-sub">Configure global preferences for Codebase Studio.</p>

      <Panel title="Appearance">
        <div className="settings-field">
          <label>Theme</label>
          <select
            className="settings-select"
            value={theme}
            onChange={(event) => setTheme(event.target.value)}
          >
            <option value="dark">Dark</option>
            <option value="system">System</option>
          </select>
        </div>
      </Panel>

      <Panel title="Default behavior">
        <div className="settings-field">
          <label>Re-open last repository on launch</label>
          <input type="checkbox" defaultChecked />
        </div>
        <div className="settings-field">
          <label>Auto-index on repository open</label>
          <input type="checkbox" defaultChecked />
        </div>
      </Panel>

      <Panel title="Keyboard shortcuts">
        <table className="shortcuts-table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Shortcut</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Open repository</td>
              <td>Ctrl+O / Cmd+O</td>
            </tr>
            <tr>
              <td>Command palette</td>
              <td>Ctrl+P / Cmd+P</td>
            </tr>
            <tr>
              <td>Global search</td>
              <td>Ctrl+Shift+F / Cmd+Shift+F</td>
            </tr>
            <tr>
              <td>Open Architecture</td>
              <td>Ctrl+G / Cmd+G</td>
            </tr>
            <tr>
              <td>Open Symbols</td>
              <td>Ctrl+Shift+S / Cmd+Shift+S</td>
            </tr>
          </tbody>
        </table>
      </Panel>

      <Panel title="Application updates">
        <div className="settings-toolbar">
          <button
            className="button button-outline"
            disabled={checking}
            onClick={handleCheckUpdates}
          >
            {checking ? "Checking&hellip;" : "Check for updates"}
          </button>
        </div>
        {updateMessage && <p className="muted">{updateMessage}</p>}
      </Panel>

      <Panel title="About Codebase Studio">
        <dl className="kv">
          <div className="kv-row">
            <dt>Name</dt>
            <dd>{appInfo?.name ?? "Codebase Studio"}</dd>
          </div>
          <div className="kv-row">
            <dt>Version</dt>
            <dd>{appInfo?.version ?? "0.1.0"}</dd>
          </div>
          <div className="kv-row">
            <dt>Identifier</dt>
            <dd>{appInfo?.identifier ?? "com.atlas.codebase-studio"}</dd>
          </div>
          <div className="kv-row">
            <dt>Platform</dt>
            <dd>{appInfo?.platform ?? "desktop"}</dd>
          </div>
          <div className="kv-row">
            <dt>Engine</dt>
            <dd>{appInfo?.engine_version ?? "0.1.0"}</dd>
          </div>
          {appInfo?.log_directory && (
            <div className="kv-row">
              <dt>Log directory</dt>
              <dd className="file-path">{appInfo.log_directory}</dd>
            </div>
          )}
        </dl>
        <p className="muted about-note">
          Codebase Studio is local-first. Repository analysis runs entirely on your machine and no
          cloud account or external service is required.
        </p>
      </Panel>
    </div>
  );
}
