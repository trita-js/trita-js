"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import { PACKAGE_MANAGERS, type PackageManager } from "@/content/package-managers";
import { choosePackageManager, useChosenPackageManager } from "@/lib/chosen-package-manager";
import { slideToChoice } from "@/lib/slide-to-choice";

/** Commands with a choice of package manager, for all of them on the page at once. MDX makes these from a bash block. */
export function PackageManagerCommands({ children }: { children: ReactNode }) {
  const chosen = useChosenPackageManager();
  const groupName = useId();
  return (
    <div className="my-6 overflow-hidden rounded-md border border-zinc-500/25 [&_pre]:my-0 [&_pre]:rounded-none [&_pre]:border-0">
      <fieldset className="not-prose flex gap-1 border-b border-zinc-500/25 px-2 py-1 text-sm">
        <legend className="sr-only">Package manager</legend>
        {PACKAGE_MANAGERS.map(({ packageManager, name }) => (
          <label
            key={packageManager}
            className="relative cursor-pointer rounded px-2 py-1 text-zinc-600 hover:text-zinc-950 has-checked:font-medium has-checked:text-zinc-950 has-focus-visible:outline-2 dark:text-zinc-400 dark:hover:text-white dark:has-checked:text-white"
          >
            <input
              type="radio"
              name={groupName}
              checked={packageManager === chosen}
              onChange={() => slideToChoice(() => choosePackageManager(packageManager))}
              className="sr-only"
            />
            {packageManager === chosen && (
              <span
                style={{ "--slide-name": `package-manager-${groupName}` } as CSSProperties}
                className="absolute inset-0 rounded bg-zinc-500/15 in-data-sliding:[view-transition-name:var(--slide-name)]"
              />
            )}
            {name}
          </label>
        ))}
      </fieldset>
      {children}
    </div>
  );
}

export function PackageManagerCommand({ packageManager, children }: { packageManager: PackageManager; children: ReactNode }) {
  return <div hidden={packageManager !== useChosenPackageManager()}>{children}</div>;
}
