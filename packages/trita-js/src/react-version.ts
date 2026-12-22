import { createRequire } from "node:module";
import path from "node:path";

function findInstalledVersion(packageName: string, appRoot: string): string | undefined {
  try {
    const requireFromApp = createRequire(path.join(appRoot, "package.json"));
    return (requireFromApp(`${packageName}/package.json`) as { version: string }).version;
  } catch {
    return undefined;
  }
}

/** Only for "~major.minor.patch". A prerelease such as 19.3.1-canary comes before 19.3.1. */
function isInRange(version: string, tildeRange: string): boolean {
  const [release, prerelease] = version.split(/-(.*)/);
  const [major, minor, patch] = release!.split(".").map(Number);
  const [lowestMajor, lowestMinor, lowestPatch] = tildeRange.slice(1).split(".").map(Number);
  return major === lowestMajor && minor === lowestMinor && (prerelease === undefined ? patch! >= lowestPatch! : patch! > lowestPatch!);
}

/**
 * What to tell the user if the app has a version of React that Trita.js is not made for. `acceptedRange` is that of the
 * peer dependency: "~19.3.1". pnpm only warns about it in passing, and a page often still works, until it does not.
 */
export function getReactVersionWarning(appRoot: string, acceptedRange: string): string | undefined {
  const reactVersion = findInstalledVersion("react", appRoot);
  const reactDomVersion = findInstalledVersion("react-dom", appRoot);
  // Not installed: the import itself fails, with a clear error.
  if (!reactVersion || !reactDomVersion) return undefined;
  if (isInRange(reactVersion, acceptedRange) && isInRange(reactDomVersion, acceptedRange)) return undefined;

  const lowestVersion = acceptedRange.slice(1);
  const [major, minor] = lowestVersion.split(".");
  return (
    `[trita] Trita.js is made for React ${lowestVersion} or a later ${major}.${minor} version, but this app has ` +
    `react ${reactVersion} and react-dom ${reactDomVersion}. Server Components can then fail in unexpected ways. ` +
    `Install react@${lowestVersion} and react-dom@${lowestVersion}.`
  );
}
