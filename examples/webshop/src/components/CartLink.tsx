"use client";

import { useSyncExternalStore } from "react";
import { CART_COUNT_COOKIE } from "@/lib/cart-count-cookie";

// "change" is for a cookie that a server function sets. "pageshow" is for the
// back button: the browser can then bring an old page back as it was.
function subscribe(onChange: () => void): () => void {
  window.cookieStore?.addEventListener("change", onChange);
  window.addEventListener("pageshow", onChange);
  return () => {
    window.cookieStore?.removeEventListener("change", onChange);
    window.removeEventListener("pageshow", onChange);
  };
}

function readCount(): number {
  const cookie = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${CART_COUNT_COOKIE}=`));
  return Number(cookie?.slice(CART_COUNT_COOKIE.length + 1)) || 0;
}

/**
 * Reads the count in the browser: the HTML is then the same for every visitor,
 * so that a shared cache may keep the page.
 */
export default function CartLink() {
  const count = useSyncExternalStore(subscribe, readCount, () => 0);
  return (
    <a href="/cart">
      Cart
      {count > 0 && (
        <span className="badge" aria-label={`${count} items`}>
          {count}
        </span>
      )}
    </a>
  );
}
