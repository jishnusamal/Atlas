import type { ComponentType } from "react";
import { Repository } from "@/app/views/Repository";
import { RepositoryOverview } from "@/app/views/RepositoryOverview";
import { Symbols } from "@/app/views/Symbols";
import { Graph } from "@/app/views/Graph";
import { Workspace } from "@/app/views/Workspace";
import { IconBranch, IconCode, IconFolder, IconGraph, IconLayout } from "@/components/Icon";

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

export type ViewId = "overview" | "repository" | "workspace" | "symbols" | "graph";

export const NAV_GROUPS: NavGroup[] = [
  { label: "Workspace", views: ["workspace", "overview"] },
  { label: "System", views: ["symbols", "graph"] },
];

export const VIEWS: Record<ViewId, View> = {
  overview: {
    id: "overview",
    label: "Overview",
    description: "Repository summary, metrics, languages, and architecture preview.",
    icon: IconLayout,
    component: RepositoryOverview,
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
  overview: RepositoryOverview,
  repository: Repository,
  workspace: Workspace,
  symbols: Symbols,
  graph: Graph,
};
