import { useSyncExternalStore } from "react";
import { PACKAGE_MANAGERS, isPackageManager, type PackageManager } from "@/content/package-managers";

const STORAGE_KEY = "package-manager";
const DEFAULT = PACKAGE_MANAGERS[0].packageManager;

/** Without storage (blocked, or full) the choice lasts until the next page. */
let chosen: PackageManager | undefined;
const listeners = new Set<() => void>();

export function choosePackageManager(packageManager: PackageManager): void {
  chosen = packageManager;
  try {
    localStorage.setItem(STORAGE_KEY, packageManager);
  } catch {}
  for (const listener of listeners) listener();
}

function getSnapshot(): PackageManager {
  if (chosen) return chosen;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isPackageManager(stored)) chosen = stored;
  } catch {}
  return (chosen ??= DEFAULT);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChosenPackageManager(): PackageManager {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT);
}
