import type { AppInfo } from "@/lib/tauri/types";
import { bridge } from "@/lib/tauri/client";
import { Panel } from "@/components/Panel";
import { useEffect, useState } from "react";

export function Overview() {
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

  const guardrails = [
    { label: "Analysis engine independent of the UI", ok: true },
    { label: "Typed frontend/backend command boundary", ok: true },
    { label: "Scoped Tauri capabilities; no shell access", ok: true },
    { label: "Local logging to disk and console", ok: true },
  ];

  return (
    <div className="overview">
      <div className="overview-hero">
        <h1 className="overview-title">Atlas</h1>
        <p className="overview-sub">
          Codebase Studio &mdash; local project intelligence, offline by default.
        </p>
      </div>

      <Panel title="Foundation status">
        <ul className="checklist">
          {guardrails.map((item, index) => (
            <li key={index} className="checklist-item">
              <span className="checkmark">{item.ok ? "\u2713" : "\u2717"}</span>
              {item.label}
            </li>
          ))}
        </ul>
      </Panel>

      <div className="overview-grid">
        <Panel title="Quick start">
          <p className="muted">
            Open the <strong>Explore workspace</strong> view, choose a folder, and run an analysis.
            File metadata is read locally &mdash; nothing leaves your machine.
          </p>
        </Panel>
        <Panel title="App information">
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
      </div>
    </div>
  );
}
