"use client";

import { useEffect } from "react";

/** What CSS cannot do for the menu of a small screen. */
export default function DocsMenuEffects({ menuId }: { menuId: string }) {
  useEffect(() => {
    const menu = document.getElementById(menuId)!;
    const largeScreen = matchMedia("(width >= 64rem)"); // lg: in Tailwind
    // It fades out only after it was open (styles.css): not when a window becomes small.
    const rememberOpen = () => {
      menu.dataset.wasOpen = "";
    };
    // An open popover would cover the page there.
    const closeOnLargeScreen = () => {
      if (!largeScreen.matches) return;
      menu.hidePopover();
      delete menu.dataset.wasOpen;
    };
    menu.addEventListener("beforetoggle", rememberOpen);
    largeScreen.addEventListener("change", closeOnLargeScreen);
    return () => {
      menu.removeEventListener("beforetoggle", rememberOpen);
      largeScreen.removeEventListener("change", closeOnLargeScreen);
    };
  }, [menuId]);

  return null;
}
