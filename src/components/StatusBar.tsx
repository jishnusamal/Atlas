import { isDesktop } from "@/lib/env";

export function StatusBar() {
  return (
    <footer className="statusbar">
      <div className="statusbar-item">Local-first &middot; no cloud account required</div>
      <div className="statusbar-divider" />
      <div className="statusbar-item">{isDesktop() ? "Desktop runtime" : "Browser preview"}</div>
    </footer>
  );
}
