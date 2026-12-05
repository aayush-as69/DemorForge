// Playwright browser agent. Executes ONLY a validated, user-approved plan:
//  - navigation restricted to approved hosts, every request SSRF-checked (public IPs only)
//  - no purchases/payments/destructive clicks, no form submission except an approved login, no CAPTCHA bypass
//  - each workflow runs in an isolated, non-persistent browser context with video recording
import fs from "node:fs";
import path from "node:path";
import { assertPublicUrl, hostAllowed, isPrivateIp } from "../lib/ssrf.js";
import { config } from "../lib/config.js";
import { log } from "../lib/logger.js";
import { startEgressProxy } from "../lib/egress_proxy.js";

export const DANGER = /\b(buy|purchase|pay(ment)?|checkout|check-out|place order|order now|subscribe|unsubscribe|delete|remove|cancel|deactivate|close account|donate|transfer|withdraw|send money|publish|log ?out|sign ?out|reset|erase|confirm|submit order|upgrade|billing)\b/i;
export const DANGER_HREF = /(logout|signout|sign-out|log-out|delete|remove|checkout|payment|billing|purchase|unsubscribe|cart\/add|\/buy)/i;
export const VIEWPORT = { width: 1280, height: 720 };

let _chromium;
async function chromium() { return (_chromium ||= (await import("playwright")).chromium); }

export async function playwrightStatus() {
  try {
    const c = await chromium();
    const exe = c.executablePath();
    return { available: !!exe && fs.existsSync(exe), executable: exe ? path.basename(path.dirname(exe)) : null, hint: "Run `npx playwright install chromium` to install the browser." };
  } catch (e) { return { available: false, error: e.message, hint: "Run `npm install` then `npx playwright install chromium`." }; }
}
/** Launches Chromium forced through a local filtering proxy (DNS-rebinding defence): the proxy resolves every name with
 *  guardedLookup and connects to the validated address, so the browser never gets to pick its own destination IP. */
export async function openBrowser() {
  const c = await chromium();
  const proxy = await startEgressProxy();
  let browser;
  try {
    browser = await c.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"], proxy: { server: `http://127.0.0.1:${proxy.port}`, bypass: "<-loopback>" } });
  } catch (e) { await proxy.close(); throw e; }
  const close = browser.close.bind(browser);
  browser.close = async () => { try { await close(); } finally { await proxy.close(); } };
  browser.egressProxy = proxy;
  return browser;
}

/** Validates the target on EVERY call. No caching: a cached "this host is public" verdict would let a DNS answer change (rebinding) bypass the check. */
async function publicHost(urlStr) { await assertPublicUrl(urlStr); return true; }

const CURSOR_SCRIPT = `(() => { if (window.__dfCursor) return; window.__dfCursor = 1;
 const add = () => { if (!document.body) return setTimeout(add, 50);
  const c = document.createElement('div'); c.id='__df_cursor'; c.style.cssText='position:fixed;z-index:2147483647;width:18px;height:18px;border-radius:50%;background:rgba(99,102,241,.85);border:2px solid #fff;box-shadow:0 0 0 2px rgba(0,0,0,.25);pointer-events:none;left:-40px;top:-40px;transition:left .08s,top .08s;transform:translate(-50%,-50%)'; document.body.appendChild(c);
  addEventListener('mousemove', e => { c.style.left=e.clientX+'px'; c.style.top=e.clientY+'px'; }, true);
  addEventListener('mousedown', e => { const r=document.createElement('div'); r.style.cssText='position:fixed;z-index:2147483646;border-radius:50%;border:3px solid rgba(99,102,241,.9);pointer-events:none;width:12px;height:12px;left:'+e.clientX+'px;top:'+e.clientY+'px;transform:translate(-50%,-50%);transition:all .5s ease-out;opacity:1'; document.body.appendChild(r); requestAnimationFrame(()=>{r.style.width='60px';r.style.height='60px';r.style.opacity='0'}); setTimeout(()=>r.remove(),600); }, true);
 }; add(); })();`;

export async function guardedContext(browser, { allowedHosts, recordDir, storageState }) {
  const ctx = await browser.newContext({
    viewport: VIEWPORT, acceptDownloads: false, permissions: [], serviceWorkers: "block", ignoreHTTPSErrors: false, storageState,
    ...(recordDir ? { recordVideo: { dir: recordDir, size: VIEWPORT } } : {}),
  });
  await ctx.addInitScript(CURSOR_SCRIPT);
  await ctx.route("**/*", async (route) => {
    const req = route.request(); const u = req.url();
    if (!/^https?:/i.test(u)) return route.continue();
    try {
      if (req.isNavigationRequest() && !hostAllowed(u, allowedHosts)) return route.abort("blockedbyclient");
      await publicHost(u);
      return route.continue();
    } catch { return route.abort("blockedbyclient"); }
  });
  // Defence in depth against DNS rebinding: the browser resolves names itself, so verify the address it actually connected to.
  // If any response came from a private/reserved address the whole context is torn down and the run fails.
  ctx.on("response", async (res) => {
    try {
      const addr = await res.serverAddr();
      if (addr && !config.allowPrivateTargets && isPrivateIp(addr.ipAddress)) {
        log.warn("browser_ssrf_blocked", { url: res.url().slice(0, 200), ip: addr.ipAddress });
        await ctx.close().catch(() => {});
      }
    } catch { /* response/context already gone */ }
  });
  ctx.on("page", (p) => { if (ctx.pages().length > 1) p.close().catch(() => {}); }); // popups/new tabs are closed
  return ctx;
}

/* ---- in-page helpers ---- */
const ENUM_FN = `(opts) => {
  const vw = innerWidth, vh = innerHeight, out = [];
  const sel = 'a[href], button, [role=button], input:not([type=hidden]), select, textarea, h1, h2, nav a, summary';
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (r.width < 8 || r.height < 8 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (opts.viewportOnly && (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw)) continue;
    const tag = el.tagName.toLowerCase();
    const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.value || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
    if (!text && tag !== 'input') continue;
    out.push({ tag, type: el.getAttribute('type') || '', role: el.getAttribute('role') || '', id: el.id || '', href: tag === 'a' ? el.href : '', text,
      box: { x: Math.max(0, r.left / vw), y: Math.max(0, r.top / vh), w: Math.min(1, r.width / vw), h: Math.min(1, r.height / vh) }, inNav: !!el.closest('nav,header') });
    if (out.length >= opts.max) break;
  }
  return { elements: out, headings: [...document.querySelectorAll('h1,h2,h3')].map(h => h.innerText.replace(/\\s+/g,' ').trim()).filter(Boolean).slice(0, 12),
    hasPassword: !!document.querySelector('input[type=password]'),
    captcha: !!document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],.g-recaptcha,.h-captcha,.cf-turnstile'),
    title: document.title };
}`;

export async function enumerate(page, { viewportOnly = false, max = 70 } = {}) {
  const res = await page.evaluate(`(${ENUM_FN})(${JSON.stringify({ viewportOnly, max })})`);
  res.elements = res.elements.map((e, i) => ({ ...e, id: `e${i}` }));
  return res;
}

async function settle(page) { await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {}); await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {}); }

async function guardedGoto(page, url, allowedHosts) {
  if (!hostAllowed(url, allowedHosts)) throw new Error(`Blocked: ${new URL(url).hostname} is not an approved domain`);
  await publicHost(url);
  const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
  await settle(page);
  return res;
}

/* ---- site inspection (read-only) ---- */
export async function inspectSite({ url, allowedHosts, maxPages = 6, storageState, onLog = () => {} }) {
  const browser = await openBrowser();
  const pages = []; const broken = []; const seen = new Set(); const queue = [url]; const discovered = new Map();
  try {
    const ctx = await guardedContext(browser, { allowedHosts, storageState });
    const page = await ctx.newPage();
    while (queue.length && pages.length < maxPages) {
      const u = queue.shift(); const key = u.split("#")[0].replace(/\/$/, "");
      if (seen.has(key)) continue; seen.add(key);
      try {
        const res = await guardedGoto(page, u, allowedHosts);
        const status = res?.status() ?? 0;
        if (status >= 400) { broken.push({ url: u, status }); continue; }
        const info = await enumerate(page, { max: 80 });
        const vp = await enumerate(page, { viewportOnly: true, max: 40 });
        const shot = await page.screenshot({ type: "png" });
        pages.push({ url: page.url(), title: info.title, status, headings: info.headings, elements: info.elements, hasLogin: info.hasPassword, captcha: info.captcha, shot: { buffer: shot, elements: vp.elements } });
        onLog(`Inspected ${page.url()} (${info.elements.length} interactive elements)`);
        for (const e of info.elements) if (e.href && hostAllowed(e.href, allowedHosts) && !DANGER_HREF.test(e.href) && !/^(mailto|tel|javascript):/i.test(e.href)) {
          const k = e.href.split("#")[0].replace(/\/$/, ""); if (!discovered.has(k)) discovered.set(k, { url: e.href, text: e.text, inNav: e.inNav });
          if (e.inNav || queue.length < maxPages) queue.push(e.href);
        }
      } catch (e) { broken.push({ url: u, error: String(e.message).split("\n")[0].slice(0, 160) }); }
    }
    await ctx.close();
  } finally { await browser.close().catch(() => {}); }
  return { startUrl: url, pages, broken, links: [...discovered.values()].slice(0, 60) };
}

/* ---- login (only after explicit user approval) ---- */
async function performLogin(page, creds, allowedHosts) {
  await guardedGoto(page, creds.loginUrl, allowedHosts);
  const info = await enumerate(page, { max: 10 });
  if (info.captcha) throw new Error("A CAPTCHA was detected on the login page. DemoForge does not bypass CAPTCHAs — record this part manually.");
  const pw = page.locator("input[type=password]:visible").first();
  if (!(await pw.count())) throw new Error("No login form was found on the login page");
  const user = page.locator("input[type=email]:visible, input[name*=user i]:visible, input[name*=email i]:visible, input[type=text]:visible").first();
  if (await user.count()) await user.fill(creds.username, { timeout: 5000 });
  await pw.fill(creds.password, { timeout: 5000 });
  const btn = page.locator("form:has(input[type=password]) button[type=submit], form:has(input[type=password]) input[type=submit], form:has(input[type=password]) button").first();
  if (await btn.count()) await btn.click({ timeout: 5000 }); else await pw.press("Enter");
  await settle(page); await page.waitForTimeout(1200);
  if (await page.locator("input[type=password]:visible").count()) throw new Error("Login did not succeed (the password field is still visible). Check the test account.");
}

function locate(page, el) {
  if (el.id) return page.locator(`#${el.id.replace(/[^\w-]/g, "\\$&")}`).first();
  if (el.href) return page.locator(`a[href=${JSON.stringify(el.href.replace(/^https?:\/\/[^/]+/, ""))}], a[href=${JSON.stringify(el.href)}]`).first();
  if (el.tag === "button" || el.role === "button") return page.getByRole("button", { name: el.text, exact: false }).first();
  return page.getByText(el.text, { exact: false }).first();
}

async function pulse(page, box) {
  await page.evaluate(({ b }) => { const d = document.createElement("div"); d.className = "__df_hl"; d.style.cssText = `position:fixed;z-index:2147483645;pointer-events:none;border:4px solid #6366f1;border-radius:8px;box-shadow:0 0 0 9999px rgba(0,0,0,.35);left:${b.x - 6}px;top:${b.y - 6}px;width:${b.width + 12}px;height:${b.height + 12}px;transition:opacity .3s`; document.body.appendChild(d); setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 400); }, 1800); }, { b: box });
}

async function runStep(page, step, ctx) {
  const el = step.elementId ? ctx.elementIndex.get(step.elementId) : null;
  switch (step.type) {
    case "goto": await guardedGoto(page, step.url, ctx.allowedHosts); await page.waitForTimeout(800); break;
    case "wait": await page.waitForTimeout(Math.min(3000, Math.max(300, Number(step.ms) || 1000))); break;
    case "scroll": {
      const frac = Math.min(1, Math.max(0.1, Number(step.amount) || 0.6));
      const total = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - innerHeight));
      const dist = Math.min(total, total * frac || 400) || 400; const steps = 14;
      await page.mouse.move(640, 400);
      for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dist / steps); await page.waitForTimeout(70); }
      await page.waitForTimeout(500); break;
    }
    case "highlight": case "click": case "fill": {
      if (!el) throw new Error("Target element is not part of the inspected page");
      if (DANGER.test(el.text || "") || DANGER_HREF.test(el.href || "")) throw new Error(`Blocked unsafe action on “${el.text}”`);
      const loc = locate(page, el);
      await loc.scrollIntoViewIfNeeded({ timeout: 5000 });
      const box = await loc.boundingBox({ timeout: 5000 }); if (!box) throw new Error(`Element “${el.text}” is not visible`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
      if (step.type === "highlight") { await pulse(page, box); await page.waitForTimeout(1600); }
      else if (step.type === "fill") { if (!(el.type === "search" || el.type === "text" || el.type === "")) throw new Error("Only search/text fields can be filled"); await loc.fill(String(step.value || "").slice(0, 80), { timeout: 5000 }); await page.waitForTimeout(700); }
      else {
        if (el.type === "submit" || el.type === "password") throw new Error("Form submission is not allowed in walkthroughs");
        await pulse(page, box); await page.waitForTimeout(500);
        const before = page.url(); await loc.click({ timeout: 6000 });
        await settle(page); await page.waitForTimeout(700);
        if (!hostAllowed(page.url(), ctx.allowedHosts)) { await page.goBack().catch(() => {}); throw new Error("Navigation left the approved domains and was reverted"); }
        ctx.navigated = page.url() !== before;
      }
      break;
    }
    case "screenshot": {
      const { elements, captcha } = await enumerate(page, { viewportOnly: true, max: 40 });
      if (captcha) throw new Error("CAPTCHA detected — cannot continue automatically");
      ctx.shots.push({ buffer: await page.screenshot({ type: "png" }), label: step.label || page.url(), elements, url: page.url() });
      break;
    }
    default: throw new Error(`Unsupported step type ${step.type}`);
  }
}

/** Execute approved workflows. Each runs in its own recorded context. Failures are recorded, never hidden. */
export async function runWorkflows({ plan, inspection, allowedHosts, credentials, workDir, onLog = () => {}, onProgress = () => {}, signal }) {
  const browser = await openBrowser();
  const elementIndex = new Map();
  for (const p of inspection.pages || []) for (const e of p.elements || []) elementIndex.set(`${p.pageIndex}:${e.id}`, e);
  const results = []; let storageState;
  try {
    if (credentials) {
      const lc = await guardedContext(browser, { allowedHosts });
      const lp = await lc.newPage();
      try { await performLogin(lp, credentials, allowedHosts); storageState = await lc.storageState(); onLog("Login succeeded with the approved test account"); }
      catch (e) { onLog(`Login failed: ${e.message}`); await lc.close(); return { workflows: (plan.workflows || []).map((w) => ({ workflowId: w.id, title: w.title, status: "failed", error: `Login failed: ${e.message}`, steps: [], screenshots: [] })), loginError: e.message }; }
      await lc.close();
    }
    const wfs = plan.workflows || [];
    for (let wi = 0; wi < wfs.length; wi++) {
      if (signal?.aborted) throw Object.assign(new Error("Cancelled"), { cancelled: true });
      const wf = wfs[wi]; onLog(`Workflow ${wi + 1}/${wfs.length}: ${wf.title}`);
      const dir = path.join(workDir, `wf-${wi}`); fs.mkdirSync(dir, { recursive: true });
      const ctx = await guardedContext(browser, { allowedHosts, recordDir: dir, storageState });
      const page = await ctx.newPage(); const video = page.video();
      const run = { allowedHosts, shots: [], elementIndex: new Map(), navigated: false };
      // element ids in the plan are namespaced by page index: "<pageIndex>:<eN>"
      for (const [k, v] of elementIndex) run.elementIndex.set(k, v);
      const steps = []; let failed = 0;
      for (let si = 0; si < wf.steps.length; si++) {
        const step = wf.steps[si]; let status = "success", error;
        for (let attempt = 0; attempt < 2; attempt++) {
          try { await runStep(page, step, run); status = "success"; error = undefined; break; }
          catch (e) {
            status = "failed"; error = String(e.message).split("\n")[0].slice(0, 220);
            if (/Blocked|not allowed|CAPTCHA|approved domains/.test(error)) break; // do not retry policy failures
            await page.waitForTimeout(800); // recovery: brief wait, then one retry
            if (attempt === 0 && step.type === "click") await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
          }
        }
        if (status === "failed") failed++;
        steps.push({ index: si, type: step.type, label: step.label || step.type, status, error });
        onLog(`  ${status === "success" ? "✓" : "✗"} ${step.type} ${step.label || ""}${error ? ` — ${error}` : ""}`);
      }
      await ctx.close();
      const videoPath = await video.path().catch(() => null);
      const ok = videoPath && fs.existsSync(videoPath);
      results.push({ workflowId: wf.id, title: wf.title, sceneHint: wf.sceneHint, status: failed === 0 ? "success" : failed < steps.length ? "partial" : "failed", steps, screenshots: run.shots, videoPath: ok ? videoPath : null });
      onProgress(((wi + 1) / wfs.length) * 85);
    }
  } finally { await browser.close().catch(() => {}); }
  log.info("walkthrough_finished", { workflows: results.length });
  return { workflows: results };
}
