import type { ViewId } from "@/app/navigation";
import { createContext, useContext, useState } from "react";

interface AppContextValue {
  activeView: ViewId;
  setActiveView: (id: ViewId) => void;
  selectedLocation: SourceLocation | null;
  setSelectedLocation: (location: SourceLocation | null) => void;
}

export interface SourceLocation {
  repositoryPath: string;
  relativePath: string;
  line: number;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [activeView, setActiveView] = useState<ViewId>("overview");
  const [selectedLocation, setSelectedLocation] = useState<SourceLocation | null>(null);
  return (
    <AppContext.Provider
      value={{ activeView, setActiveView, selectedLocation, setSelectedLocation }}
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
