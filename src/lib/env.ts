// Runtime capability detection. Everything in this module is safe to import
// from any environment (Tauri desktop, browser preview, tests).

import { isTauri } from "@tauri-apps/api/core";

/** True when running inside the Tauri desktop shell (webview + Rust backend). */
export function isDesktop(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}
