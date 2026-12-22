import { PAGE_SETTINGS_ELEMENT_ID, PAGE_SETTINGS_GLOBAL, type PageSettings } from "./shared-with-server.ts";

declare global {
  interface Window {
    [PAGE_SETTINGS_GLOBAL]?: PageSettings;
  }
}

export function readPageSettings(): PageSettings {
  if (window[PAGE_SETTINGS_GLOBAL]) return window[PAGE_SETTINGS_GLOBAL];
  const settingsElement = document.getElementById(PAGE_SETTINGS_ELEMENT_ID);
  if (!settingsElement) throw new Error(`[trita] this page has no settings from the server (self.${PAGE_SETTINGS_GLOBAL} or #${PAGE_SETTINGS_ELEMENT_ID})`);
  return (window[PAGE_SETTINGS_GLOBAL] = JSON.parse(settingsElement.textContent!) as PageSettings);
}
