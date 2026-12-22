/**
 * Puts the chosen theme on <html>. Inline in the <head>, so before the first paint. The storage event comes from another
 * tab, or from ThemeToggle. A page from the bfcache missed it, hence pageshow.
 */
export const THEME_SCRIPT = `(() => {
  const color = document.createElement("meta");
  color.name = "theme-color";
  const apply = (theme) => {
    if (theme === "light" || theme === "dark") {
      document.documentElement.dataset.theme = theme;
      color.content = theme === "dark" ? "#09090b" : "#ffffff";
      document.head.prepend(color);
    } else {
      delete document.documentElement.dataset.theme;
      color.remove();
    }
  };
  const applyStored = () => {
    try {
      apply(localStorage.getItem("theme"));
    } catch {}
  };
  applyStored();
  addEventListener("storage", ({ key, newValue }) => {
    if (key === "theme" || key === null) apply(newValue);
  });
  addEventListener("pageshow", ({ persisted }) => {
    if (persisted) applyStored();
  });
})();`;
