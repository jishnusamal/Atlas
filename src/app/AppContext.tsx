import type { ViewId } from "@/app/navigation";
import { createContext, useContext, useState } from "react";

interface AppContextValue {
  activeView: ViewId;
  setActiveView: (id: ViewId) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [activeView, setActiveView] = useState<ViewId>("overview");
  return (
    <AppContext.Provider value={{ activeView, setActiveView }}>{children}</AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
}
