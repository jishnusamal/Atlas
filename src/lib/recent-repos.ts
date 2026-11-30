const STORAGE_KEY = "atlas:recent-repositories";
const PENDING_KEY = "atlas:pending-repository";
const MAX_RECENT = 10;

export interface RecentRepository {
  path: string;
  name: string;
  opened_at: number;
}

function readRecent(): RecentRepository[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as RecentRepository[];
  } catch {
    return [];
  }
}

function writeRecent(repos: RecentRepository[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(repos.slice(0, MAX_RECENT)));
  } catch {
    // Storage may be unavailable or quota-exceeded; recent repos are non-critical.
  }
}

export function addRecentRepository(path: string, name: string): void {
  const now = Date.now();
  const repos = readRecent().filter((r) => r.path !== path);
  repos.unshift({ path, name, opened_at: now });
  writeRecent(repos);
}

export function getRecentRepositories(): RecentRepository[] {
  return readRecent();
}

export function removeRecentRepository(path: string): void {
  writeRecent(readRecent().filter((r) => r.path !== path));
}

export function setPendingRepository(path: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PENDING_KEY, path);
  } catch {
    // Non-critical.
  }
}

export function takePendingRepository(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const path = localStorage.getItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
    return path;
  } catch {
    return null;
  }
}
