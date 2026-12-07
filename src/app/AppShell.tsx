import { VIEWS } from "@/app/navigation";
import { StatusBar } from "@/components/StatusBar";
import { TopBar } from "@/components/TopBar";
import { Sidebar } from "@/components/Sidebar";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Welcome } from "@/app/views/Welcome";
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
  const { activeView, setActiveView, repositoryPath } = useApp();

  const view = VIEWS[activeView];
  const View = view.component;

  // When no repository is open, always show the Welcome screen regardless of
  // the stored active view. Once a repository is opened, the shell renders the
  // selected primary navigation view.
  const Content = repositoryPath ? View : Welcome;

  return (
    <div className="shell">
      <aside className="sidebar">
        <Sidebar activeView={activeView} onSelect={setActiveView} />
      </aside>
      <section className="content">
        <TopBar view={view} />
        <main className="main" tabIndex={-1}>
          <ErrorBoundary>
            <Content />
          </ErrorBoundary>
        </main>
        <footer className="statusbar">
          <StatusBar />
        </footer>
      </section>
    </div>
  );
}
