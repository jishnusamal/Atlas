import { useApp } from "@/app/AppContext";
import { PRIMARY_VIEWS, SETTINGS_VIEWS, VIEWS, type ViewId } from "@/app/navigation";

interface SidebarProps {
  activeView: ViewId;
  onSelect: (id: ViewId) => void;
}

export function Sidebar({ activeView, onSelect }: SidebarProps) {
  const { repositoryPath, repoInfo, setRepositoryPath, setRepoInfo } = useApp();

  const handleSwitch = () => {
    setRepositoryPath(null);
    setRepoInfo(null);
    onSelect("welcome");
  };

  const handleOpen = async () => {
    const { bridge } = await import("@/lib/tauri/client");
    const picked = await bridge.pickDirectory();
    if (!picked.ok || !picked.data) return;
    const opened = await bridge.openRepository(picked.data);
    if (opened.ok) {
      setRepositoryPath(picked.data);
      setRepoInfo(opened.data);
      onSelect("overview");
    }
  };

  const groupItems = (group: { label: string; views: ViewId[] }) => (
    <>
      <div className="sidebar-group-label">{group.label}</div>
      {group.views.map((id) => {
        const view = VIEWS[id];
        const Icon = view.icon;
        const active = activeView === id;
        return (
          <button
            key={id}
            type="button"
            role="link"
            aria-current={active ? "page" : undefined}
            aria-label={active ? `${view.label}, current view` : view.label}
            className={active ? "sidebar-item sidebar-item-active" : "sidebar-item"}
            onClick={() => onSelect(id)}
          >
            <Icon className="sidebar-item-icon" />
            <span className="sidebar-item-label">{view.label}</span>
          </button>
        );
      })}
    </>
  );

  return (
    <nav className="sidebar" aria-label="Main navigation">
      <div className="sidebar-brand">
        <div className="sidebar-mark">A</div>
        <div className="sidebar-words">
          <div className="sidebar-name">Atlas</div>
          <div className="sidebar-sub">Codebase Studio</div>
        </div>
      </div>

      <div className="sidebar-repo">
        <div className="sidebar-repo-label">Repository</div>
        {repositoryPath && repoInfo ? (
          <div className="sidebar-repo-info" onClick={handleSwitch} role="button" tabIndex={0}>
            <div className="sidebar-repo-name">{repoInfo.name}</div>
            <div className="sidebar-repo-path" title={repoInfo.root}>
              {repoInfo.root}
            </div>
          </div>
        ) : (
          <div className="sidebar-repo-empty">
            <p className="sidebar-repo-empty-text">No repository open</p>
            <button className="button button-primary button-small" onClick={handleOpen}>
              Open repository
            </button>
          </div>
        )}
      </div>

      {groupItems({ label: "Navigation", views: PRIMARY_VIEWS })}
      {groupItems({ label: "Settings", views: SETTINGS_VIEWS })}

      <div className="sidebar-spacer" />
      <div className="sidebar-footer">
        <div className="sidebar-footer-line">Local-first</div>
        <div className="sidebar-footer-line">v0.1.0</div>
      </div>
    </nav>
  );
}
