import type { RepoInfo } from "@/lib/tauri/types";
import type { ViewId } from "@/app/navigation";
import { createContext, useContext, useState } from "react";

interface AppContextValue {
  activeView: ViewId;
  setActiveView: (id: ViewId) => void;
  selectedLocation: SourceLocation | null;
  setSelectedLocation: (location: SourceLocation | null) => void;
  repositoryPath: string | null;
  setRepositoryPath: (path: string | null) => void;
  repoInfo: RepoInfo | null;
  setRepoInfo: (info: RepoInfo | null) => void;
}

export interface SourceLocation {
  repositoryPath: string;
  relativePath: string;
  line: number;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [activeView, setActiveView] = useState<ViewId>("welcome");
  const [selectedLocation, setSelectedLocation] = useState<SourceLocation | null>(null);
  const [repositoryPath, setRepositoryPath] = useState<string | null>(null);
  const [repoInfo, setRepoInfo] = useState<RepoInfo | null>(null);
  return (
    <AppContext.Provider
      value={{
        activeView,
        setActiveView,
        selectedLocation,
        setSelectedLocation,
        repositoryPath,
        setRepositoryPath,
        repoInfo,
        setRepoInfo,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
}
