/** The package managers that a command in the docs is shown for. The first is what the server renders. */
export const PACKAGE_MANAGERS = [
  { packageManager: "npm", name: "npm" },
  { packageManager: "pnpm", name: "pnpm" },
  { packageManager: "yarn", name: "Yarn" },
  { packageManager: "bun", name: "Bun" },
] as const;

export type PackageManager = (typeof PACKAGE_MANAGERS)[number]["packageManager"];

export const isPackageManager = (value: unknown): value is PackageManager =>
  PACKAGE_MANAGERS.some(({ packageManager }) => packageManager === value);
