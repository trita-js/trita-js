"use client";

import Icon from "@/components/Icon";

function toggleTheme(): void {
  const systemTheme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const newTheme = (document.documentElement.dataset.theme ?? systemTheme) === "dark" ? "light" : "dark";
  try {
    localStorage.setItem("theme", newTheme);
  } catch {
    // Without storage the choice lasts until the next page.
  }
  // The browser sends this event only to other tabs. The script in the <head> listens to it (theme-script.ts).
  dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: newTheme }));
}

/** With the fade of a view transition, as between two pages. */
function fadeToOtherTheme(): void {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return toggleTheme();
  document.startViewTransition(toggleTheme);
}

/** Switches between light and dark. The page follows the system until the first click, and after that the choice stays. */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      aria-label="Switch between light and dark"
      title="Switch between light and dark"
      onClick={fadeToOtherTheme}
      className={`p-2 text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white [@media(scripting:none)]:hidden ${className}`}
    >
      {/* CSS picks the icon: the server does not know the theme, and before hydration it would show the wrong one. */}
      <Icon className="size-5">
        <g className="dark:hidden">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </g>
        <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" className="hidden dark:inline" />
      </Icon>
    </button>
  );
}
