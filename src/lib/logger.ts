// Logging bridge. Logs go to the browser console everywhere, and are forwarded
// to the Tauri log plugin (stdout + platform log dir) on the desktop.

import { debug, error, info, warn } from "@tauri-apps/plugin-log";
import { isDesktop } from "./env";

function wrap(fn: (message: string, ...args: any[]) => void) {
  return (message: string, ...args: any[]) => {
    try {
      if (isDesktop()) {
        fn(message, ...args);
      }
    } catch {
      // Logging must never crash the UI.
    }
  };
}

export const logger = {
  debug: wrap(debug),
  info: wrap(info),
  warn: wrap(warn),
  error: wrap(error),
};
