import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const OUT_DIR = path.resolve("screenshots/e2e");

const BRAVE_PATHS = [
  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "BraveSoftware\\Brave-Browser\\Application\\brave.exe")
    : "",
].filter(Boolean);

const CHROME_PATHS = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

function findBrowserExecutable() {
  for (const p of [...BRAVE_PATHS, ...CHROME_PATHS]) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const results = [];
function record(name, passed, detail = "") {
  results.push({ name, passed, detail });
  console.log(`[${passed ? "PASS" : "FAIL"}] ${name}${detail ? ` — ${detail}` : ""}`);
}

function overlaps(a, b) {
  if (!a || !b) return false;
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

async function auditLayout(page, label, isMobile) {
  const metrics = await page.evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const header = box(document.querySelector("header"));
    const rail = box(document.querySelector('nav[aria-label="Primary"]'));
    const sheet = box(document.querySelector(".sq-arch-sheet"));
    const footer = box(document.querySelector("footer"));
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;

    // Check header children don't overlap each other or overflow header
    const hdrButtons = [...document.querySelectorAll("header button, header a, header span.chip")];
    let hdrClipped = 0;
    for (const el of hdrButtons) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) hdrClipped++;
    }

    return { header, rail, sheet, footer, overflowX, hdrClipped, innerW: window.innerWidth, innerH: window.innerHeight };
  });

  record(`${label}: no horizontal overflow`, metrics.overflowX <= 1, `overflowX=${metrics.overflowX}px`);
  record(`${label}: header buttons within viewport`, metrics.hdrClipped === 0, `clipped=${metrics.hdrClipped}`);
  record(`${label}: sheet rendered`, Boolean(metrics.sheet && metrics.sheet.height > 200), metrics.sheet ? `${Math.round(metrics.sheet.width)}x${Math.round(metrics.sheet.height)}` : "missing");
  record(`${label}: header does not overlap sheet`, !overlaps(metrics.header, metrics.sheet));
  if (!isMobile) {
    if (metrics.rail) {
      record(`${label}: rail does not overlap sheet`, !overlaps(metrics.rail, metrics.sheet));
    }
    if (metrics.footer) {
      record(`${label}: footer does not overlap sheet`, !overlaps(metrics.footer, metrics.sheet));
    }
  }
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = findBrowserExecutable();
  if (!executablePath) throw new Error("No Brave/Chrome/Edge executable found.");

  const browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(() => {
      try {
        localStorage.setItem("sq-desktop-tour-done", "1");
      } catch { /* ignore */ }
    });
    const page = await context.newPage();
    page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. /login (Desktop 1440x900)
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(600);
    await auditLayout(page, "/login (1440x900)", false);
    await page.screenshot({ path: path.join(OUT_DIR, "arch-login-desktop.png") });

    // Create guest profile
    const guestBtn = page.locator('button:has-text("Start studying"), button:has-text("Continue without an account")').first();
    if (await guestBtn.isVisible().catch(() => false)) {
      await guestBtn.click();
      await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 25000 }).catch(() => undefined);
    }

    // 2. Desktop routes (1440x900)
    for (const [route, shot] of [["/", "arch-home-desktop.png"], ["/notes", "arch-notes-desktop.png"], ["/code", "arch-code-desktop.png"], ["/tasks", null], ["/timer", null]]) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForTimeout(700);
      await auditLayout(page, `${route} (1440x900)`, false);
      if (shot) await page.screenshot({ path: path.join(OUT_DIR, shot) });
    }

    // 3. Laptop viewport (1366x768)
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(600);
    await auditLayout(page, "/ (1366x768)", false);
    await page.screenshot({ path: path.join(OUT_DIR, "arch-home-laptop.png") });

    // 4. Mobile viewport (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(600);
    await auditLayout(page, "/ (390x844)", true);
    await page.screenshot({ path: path.join(OUT_DIR, "arch-home-mobile.png") });

    await page.goto(`${BASE_URL}/notes`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(600);
    await auditLayout(page, "/notes (390x844)", true);

    record("Zero console/page errors", consoleErrors.length === 0 && pageErrors.length === 0, `console=${consoleErrors.length} page=${pageErrors.length}`);
    if (consoleErrors.length || pageErrors.length) {
      console.log("Errors:", [...consoleErrors, ...pageErrors]);
    }
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
