import { ViewId } from "@/app/navigation";
import { IconGrid, IconFolder, IconSettings } from "@/components/Icon";

export function Sidebar({
  activeView,
  onSelect,
}: {
  activeView: ViewId;
  onSelect: (id: ViewId) => void;
}) {
  return (
    <nav className="sidebar" aria-label="Main navigation">
      <div className="sidebar-brand">
        <div className="sidebar-mark">A</div>
        <div className="sidebar-words">
          <div className="sidebar-name">Atlas</div>
          <div className="sidebar-sub">Codebase Studio</div>
        </div>
      </div>

      <button
        type="button"
        role="link"
        aria-current={activeView === "overview" ? "page" : undefined}
        aria-label={activeView === "overview" ? "Overview, current view" : "Overview"}
        className={activeView === "overview" ? "sidebar-item sidebar-item-active" : "sidebar-item"}
        onClick={() => onSelect("overview")}
      >
        <IconGrid className="sidebar-item-icon" />
        <span className="sidebar-item-label">Overview</span>
      </button>

      <button
        type="button"
        role="link"
        aria-current={activeView === "workspace" ? "page" : undefined}
        aria-label={
          activeView === "workspace" ? "Explore workspace, current view" : "Explore workspace"
        }
        className={activeView === "workspace" ? "sidebar-item sidebar-item-active" : "sidebar-item"}
        onClick={() => onSelect("workspace")}
      >
        <IconFolder className="sidebar-item-icon" />
        <span className="sidebar-item-label">Explore workspace</span>
      </button>

      <button
        type="button"
        role="link"
        aria-current={activeView === "settings" ? "page" : undefined}
        aria-label={activeView === "settings" ? "Settings, current view" : "Settings"}
        className={activeView === "settings" ? "sidebar-item sidebar-item-active" : "sidebar-item"}
        onClick={() => onSelect("settings")}
      >
        <IconSettings className="sidebar-item-icon" />
        <span className="sidebar-item-label">Settings</span>
      </button>

      <div className="sidebar-spacer" />

      <div className="sidebar-footer">
        <div className="sidebar-footer-line">Local-first</div>
        <div className="sidebar-footer-line">v0.1.0</div>
      </div>
    </nav>
  );
}
