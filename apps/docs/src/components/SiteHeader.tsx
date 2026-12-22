import type { ReactNode } from "react";
import Logo from "@/components/Logo";
import { SITE_NAME } from "@/lib/site-name";

/** The bar at the top of every page, always in view. z-10: the results of the search box go over the page. */
export default function SiteHeader({ children }: { children: ReactNode }) {
  return (
    <header className="in-data-sliding:[view-transition-name:docs-bar] sticky top-0 z-10 border-b border-zinc-500/25 bg-white text-sm dark:bg-zinc-950">
      <div className="relative mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:gap-3 lg:gap-6">
        <a href="/" className="flex items-center gap-2 text-lg font-bold">
          {/* The bar of the docs is full on a screen of 320 pixels. */}
          <Logo className="size-5 max-[22rem]:hidden" />
          {SITE_NAME}
        </a>
        {children}
      </div>
    </header>
  );
}
