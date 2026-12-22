// npm ignores the exports in publishConfig, and does not know the versions of the catalog: the package would not work.
if (!process.env.npm_config_user_agent?.startsWith("pnpm/")) {
  console.error("Pack and publish trita-js with pnpm: pnpm publish. With npm, the package would be broken.");
  process.exit(1);
}
