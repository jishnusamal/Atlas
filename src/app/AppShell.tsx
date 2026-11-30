import { VIEWS, type ViewId } from "@/app/navigation";
import { StatusBar } from "@/components/StatusBar";
import { TopBar } from "@/components/TopBar";
import { Sidebar } from "@/components/Sidebar";
import { useState } from "react";
import "@/styles/shell.css";

export function AppShell() {
  const [activeView, setActiveView] = useState<ViewId>("overview");

  const view = VIEWS[activeView];
  const View = view.component;

  return (
    <div className="shell">
      <aside className="sidebar">
        <Sidebar activeView={activeView} onSelect={setActiveView} />
      </aside>
      <section className="content">
        <TopBar view={view} />
        <main className="main" tabIndex={-1}>
          <View />
        </main>
        <footer className="statusbar">
          <StatusBar />
        </footer>
      </section>
    </div>
  );
}
