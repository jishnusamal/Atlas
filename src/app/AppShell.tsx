import { VIEWS } from "@/app/navigation";
import { StatusBar } from "@/components/StatusBar";
import { TopBar } from "@/components/TopBar";
import { Sidebar } from "@/components/Sidebar";
import { AppProvider, useApp } from "@/app/AppContext";
import "@/styles/shell.css";

export function AppShell() {
  return (
    <AppProvider>
      <AppShellBody />
    </AppProvider>
  );
}

function AppShellBody() {
  const { activeView, setActiveView } = useApp();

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
