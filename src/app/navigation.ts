import type { ComponentType } from "react";
import { RepositoryOverview } from "@/app/views/RepositoryOverview";
import { Explorer } from "@/app/views/Explorer";
import { Architecture } from "@/app/views/Architecture";
import { Symbols } from "@/app/views/Symbols";
import { ImpactAnalysis } from "@/app/views/ImpactAnalysis";
import { Search } from "@/app/views/Search";
import { Welcome } from "@/app/views/Welcome";
import { RepositorySettings } from "@/app/views/RepositorySettings";
import { AppSettings } from "@/app/views/AppSettings";
import {
  IconLayout,
  IconFolder,
  IconGraph,
  IconCode,
  IconImpact,
  IconSearch,
  IconHome,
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

export type ViewId =
  | "overview"
  | "explorer"
  | "architecture"
  | "symbols"
  | "impact"
  | "search"
  | "welcome"
  | "repository-settings"
  | "app-settings";

export const PRIMARY_VIEWS: ViewId[] = [
  "overview",
  "explorer",
  "architecture",
  "symbols",
  "impact",
  "search",
];

export const SETTINGS_VIEWS: ViewId[] = ["repository-settings", "app-settings"];

export const NAV_GROUPS: NavGroup[] = [
  { label: "Navigation", views: PRIMARY_VIEWS },
  { label: "Settings", views: SETTINGS_VIEWS },
];

export const VIEWS: Record<ViewId, View> = {
  overview: {
    id: "overview",
    label: "Overview",
    description: "Repository summary, metrics, languages, and architecture preview.",
    icon: IconLayout,
    component: RepositoryOverview,
  },
  explorer: {
    id: "explorer",
    label: "Explorer",
    description: "Browse repository structure and inspect source code.",
    icon: IconFolder,
    component: Explorer,
  },
  architecture: {
    id: "architecture",
    label: "Architecture",
    description: "Interactive dependency graph of the repository.",
    icon: IconGraph,
    component: Architecture,
  },
  symbols: {
    id: "symbols",
    label: "Symbols",
    description: "Searchable index of code entities across the repository.",
    icon: IconCode,
    component: Symbols,
  },
  impact: {
    id: "impact",
    label: "Impact",
    description: "Investigate which components are affected by a change.",
    icon: IconImpact,
    component: ImpactAnalysis,
  },
  search: {
    id: "search",
    label: "Search",
    description: "Unified repository-wide search across files, symbols, and content.",
    icon: IconSearch,
    component: Search,
  },
  welcome: {
    id: "welcome",
    label: "Welcome",
    description: "Open or add a repository to get started.",
    icon: IconHome,
    component: Welcome,
  },
  "repository-settings": {
    id: "repository-settings",
    label: "Repository settings",
    description: "Configure analysis and indexing for the open repository.",
    icon: IconSettings,
    component: RepositorySettings,
  },
  "app-settings": {
    id: "app-settings",
    label: "Application settings",
    description: "Configure global application preferences.",
    icon: IconSettings,
    component: AppSettings,
  },
};

export const VIEW_COMPONENTS: Record<ViewId, ComponentType> = {
  overview: RepositoryOverview,
  explorer: Explorer,
  architecture: Architecture,
  symbols: Symbols,
  impact: ImpactAnalysis,
  search: Search,
  welcome: Welcome,
  "repository-settings": RepositorySettings,
  "app-settings": AppSettings,
};
