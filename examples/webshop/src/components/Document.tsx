import type { ReactNode } from "react";
import CartLink from "@/components/CartLink";
import "@/assets/styles.css";

export default function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/images/compass.svg" type="image/svg+xml" />
      </head>
      <body>
        <header className="site-header">
          <a className="site-name" href="/">
            Waymark
          </a>
          <nav>
            <a href="/admin/prices">Prices</a>
            <CartLink />
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
