import type { ChildProcess } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { buildForProduction, startServer } from "./production-server.ts";

/**
 * What only a real browser shows: hydration, streaming, a Content Security Policy that is enforced, and the call of a
 * server function. On a production build of test/browser-fixture. The HTTP side of all this is in adapters.test.ts.
 */
const root = fileURLToPath(new URL("./browser-fixture", import.meta.url));
let url: string;
let server: ChildProcess | undefined;
let browser: Browser;
let page: Page;
/** Everything that goes wrong in the page, such as a hydration error or a script that the policy blocks. */
let problems: string[];

async function openPage(options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ baseURL: url, ...options });
  context.setDefaultTimeout(5000);
  page = await context.newPage();
  problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
}

const button = (name: string) => page.getByRole("button", { name, exact: true });
const waitForText = (text: string) => page.getByText(text, { exact: true }).waitFor();

beforeAll(async () => {
  await buildForProduction(root, "browser");
  ({ url, child: server } = await startServer(root));
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  server?.kill("SIGTERM");
  rmSync(path.join(root, "dist"), { recursive: true, force: true });
});

beforeEach(() => openPage());

afterEach(async () => {
  await page.context().close();
  expect(problems).toEqual([]);
});

test("a page with a strict policy hydrates, fetches a server component, and runs a form action in the browser", async () => {
  await page.goto("/with-policy");
  await button("Counter 3").click();
  await button("Counter 4").waitFor();
  await button("Fetch part").click();
  await waitForText("Part 4");
  await button("Submitted 0 times").click();
  await button("Submitted 1 times").waitFor();
});

test("a page that streams works before its slow part is there, and the slow part works too", async () => {
  await page.goto("/streams", { waitUntil: "commit" });
  await waitForText("Loading…");
  await button("Counter 3").click();
  await button("Counter 4").waitFor();
  await fetch(`${url}/finish-slow-part`);
  await button("Counter 100").click();
  await button("Counter 101").waitFor();
  await button("Counter 4").waitFor();
  expect(await page.getByText("Loading…").count()).toBe(0);
});

describe.each([true, false])("a form with a server function, JavaScript: %s", (javaScriptEnabled) => {
  beforeEach(async () => {
    await page.context().close();
    await openPage({ javaScriptEnabled });
  });

  test("shows an error and then the result, and keeps the state in between", async () => {
    await page.goto("/sign-up");
    await button("Sign up").click();
    await waitForText("Error: empty");
    await page.locator("input[name=name]").fill("Ada");
    await button("Sign up").click();
    await waitForText("Message: Welcome Ada");
    await waitForText("Submitted: 2");
  });

  test("a redirect() to an anchor of the same page: new data, at the anchor, and the form can be used again", async () => {
    await page.goto("/notes");
    // Twice: the second time the address already has the anchor.
    for (const note of ["first", "second"].map((name) => `${name}, JavaScript: ${javaScriptEnabled}`)) {
      await page.locator("input[name=note]").fill(note);
      await button("Add").click();
      await waitForText(`Newest: ${note}`);
      await button("Add").waitFor();
      expect(new URL(page.url()).hash).toBe("#newest");
      const isInView = () => page.locator("#newest").evaluate((element) => element.getBoundingClientRect().top < innerHeight);
      await expect.poll(isInView).toBe(true);
    }
  });
});

test("a redirect() to another page, with a cookie", async () => {
  await page.goto("/to-thanks");
  await button("Add").click();
  await waitForText("Cookie: yes");
  expect(new URL(page.url()).pathname).toBe("/thanks");
});
