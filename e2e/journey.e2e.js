// Browser journey against a PRODUCTION build (`npm run build` first): auth guard → register → create project →
// editor empty state → search → sign out. Run with `npm run test:e2e`. Needs DATABASE_URL, APP_SECRET and Playwright Chromium.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright";

const PORT = process.env.E2E_PORT || "3917";
const BASE = `http://127.0.0.1:${PORT}`;
let server, browser, page;
const email = `e2e-${Date.now()}@example.com`;

async function waitForServer(ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }
  throw new Error("server did not start");
}

before(async () => {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], { env: { ...process.env, NODE_ENV: "production", ALLOW_PRIVATE_TARGETS: "false", APP_SECRET: randomBytes(48).toString("base64") }, stdio: "pipe" });
  for (const s of [server.stdout, server.stderr]) s.on("data", (d) => { if (process.env.E2E_DEBUG) process.stderr.write(d); });
  await waitForServer();
  browser = await chromium.launch({ args: ["--no-sandbox"] });
  page = await (await browser.newContext()).newPage();
});
after(async () => { await browser?.close(); server?.kill("SIGTERM"); });

test("unauthenticated visitors are sent to the login page", async () => {
  await page.goto(BASE + "/projects");
  await page.waitForURL("**/login");
  assert.ok(await page.getByRole("button", { name: "Sign in" }).isVisible());
});

test("register, land on the studio, and create a project", async () => {
  await page.getByRole("button", { name: "No account? Register" }).click();
  await page.getByLabel("Name", { exact: true }).fill("E2E User");
  await page.getByLabel("Email").fill(email);
  await page.locator("input[autocomplete=new-password]").fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(`${BASE}/`);
  await page.getByRole("button", { name: "Sign out" }).waitFor();
  // Same-origin fetch so the CSRF/origin check sees a real browser request.
  const made = await page.evaluate(async () => { const r = await fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "E2E Demo Project" }) }); return { ok: r.ok, status: r.status }; });
  assert.ok(made.ok, `create project failed: ${made.status}`);
});

test("projects list, search and the editor empty state work", async () => {
  await page.goto(BASE + "/projects");
  await page.getByText("E2E Demo Project").first().waitFor();
  await page.locator("#df-search").fill("e2e demo");
  await page.getByRole("button", { name: /E2E Demo Project/ }).last().waitFor();
  await page.goto(BASE + "/editor");
  await page.getByText("Create your first video draft").waitFor();
  await page.getByText("You need an approved script first.").waitFor();
});

test("signing out returns to the login page and protects the app again", async () => {
  await page.goto(BASE + "/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login");
  await page.goto(BASE + "/projects");
  await page.waitForURL("**/login");
});
