# Security

## Report a vulnerability

**Please do not open a public issue for it.**
[Report it privately on GitHub](https://github.com/trita-js/trita-js/security/advisories/new) instead. Only the
maintainers see the report, and you can discuss it with them there.

What helps:

- The version of `trita-js`, and the base: Hono or a plain fetch handler.
- What an attacker can do with it.
- The smallest app or request that shows it.

A fix comes out as a new version, with a security advisory that says which versions have the problem. It names you as
the finder, unless you do not want that.

## Which versions get fixes

Before 1.0, only the newest version. See [Older versions](CONTRIBUTING.md#older-versions).

## What belongs here

A vulnerability in the package `trita-js`, for example:

- A visitor gets data of another visitor, such as from a cache.
- A request runs code on the server that the app did not expose as a server function.
- Text from a visitor ends up as a script in the page.
- Code or data that is only for the server ends up in the browser.

A vulnerability in React, Vite or Hono belongs with that project. Not sure where it belongs? Report it here.
