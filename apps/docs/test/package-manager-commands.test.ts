import { expect, test } from "vitest";
import { commandFor } from "../mdx/remark-package-manager-commands";

test.each([
  ["npm install react@19.3.1 vite", "pnpm add react@19.3.1 vite", "yarn add react@19.3.1 vite", "bun add react@19.3.1 vite"],
  [
    "npm install --save-exact react@19.3.1",
    "pnpm add --save-exact react@19.3.1",
    "yarn add --exact react@19.3.1",
    "bun add --exact react@19.3.1",
  ],
  ["npm install --save-dev vite", "pnpm add --save-dev vite", "yarn add --dev vite", "bun add --dev vite"],
  ["npm run build", "pnpm build", "yarn build", "bun run build"],
  ["npm start", "pnpm start", "yarn start", "bun run start"],
])("%s", (npm, pnpm, yarn, bun) => {
  expect(commandFor("npm", npm)).toBe(npm);
  expect(commandFor("pnpm", npm)).toBe(pnpm);
  expect(commandFor("yarn", npm)).toBe(yarn);
  expect(commandFor("bun", npm)).toBe(bun);
});

test("an unknown command is an error", () => {
  expect(() => commandFor("yarn", "npm prune --omit=dev")).toThrow("npm prune");
});
