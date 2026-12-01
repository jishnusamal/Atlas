import type { ComponentType } from "react";
import { Overview } from "@/app/views/Overview";
import { Repository } from "@/app/views/Repository";
import { Settings } from "@/app/views/Settings";
import { Symbols } from "@/app/views/Symbols";
import { Graph } from "@/app/views/Graph";
import { Workspace } from "@/app/views/Workspace";
import {
  IconBranch,
  IconCode,
  IconFolder,
  IconGrid,
  IconGraph,
  IconSettings,
} from "@/components/Icon";

export interface NavGroup {
  label: string;
  views: ViewId[];
}

export interface View {
  id: ViewId;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  component: ComponentType;
}

export type ViewId = "overview" | "repository" | "workspace" | "settings" | "symbols" | "graph";

export const NAV_GROUPS: NavGroup[] = [
  { label: "Workspace", views: ["overview", "workspace"] },
  { label: "System", views: ["settings", "symbols", "graph"] },
];

export const VIEWS: Record<ViewId, View> = {
  overview: {
    id: "overview",
    label: "Overview",
    description: "Project status and foundation health.",
    icon: IconGrid,
    component: Overview,
  },
  repository: {
    id: "repository",
    label: "Repository",
    description: "Browse an open local repository and read its source files.",
    icon: IconBranch,
    component: Repository,
  },
  workspace: {
    id: "workspace",
    label: "Explore workspace",
    description: "Pick a folder and run a local analysis.",
    icon: IconFolder,
    component: Workspace,
  },
  settings: {
    id: "settings",
    label: "Settings",
    description: "App information, permissions, and logs.",
    icon: IconSettings,
    component: Settings,
  },
  symbols: {
    id: "symbols",
    label: "Symbols",
    description: "Browse indexed TypeScript symbols across repositories.",
    icon: IconCode,
    component: Symbols,
  },
  graph: {
    id: "graph",
    label: "Dependency graph",
    description: "Navigate the resolved module dependency graph.",
    icon: IconGraph,
    component: Graph,
  },
};

export const VIEW_COMPONENTS: Record<ViewId, ComponentType> = {
  overview: Overview,
  repository: Repository,
  workspace: Workspace,
  settings: Settings,
  symbols: Symbols,
  graph: Graph,
};
