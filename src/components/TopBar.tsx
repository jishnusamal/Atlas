import { isDesktop } from "@/lib/env";
import { IconActivity } from "@/components/Icon";

export function TopBar({ view }: { view: { label: string; description: string } }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-title">{view.label}</div>
        <div className="topbar-desc">{view.description}</div>
        <div className="topbar-status">
          <span className="pill">
            <IconActivity className="pill-icon" />
            {isDesktop() ? "Tauri desktop" : "Browser preview"}
          </span>
        </div>
      </div>
    </header>
  );
}
