import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const HEADLESS = process.env.HEADLESS !== "false";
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
  const icon = passed ? "PASS" : "FAIL";
  console.log(`[${icon}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    throw new Error("No Brave/Chrome/Edge executable found. Set CHROME_PATH or install Brave.");
  }
  console.log(`Launching browser: ${executablePath} (headless=${HEADLESS})`);

  const browser = await chromium.launch({
    executablePath,
    headless: HEADLESS,
    args: ["--no-sandbox"],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(() => {
      try {
        localStorage.setItem("sq-desktop-tour-done", "1");
      } catch {
        /* ignore */
      }
    });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // 0. Create guest profile on /login so Boot.tsx doesn't redirect protected routes
    const t0 = performance.now();
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const guestBtn = page
      .locator('button:has-text("Start studying"), button:has-text("Continue without an account")')
      .first();
    await guestBtn.waitFor({ state: "visible", timeout: 25000 }).catch(() => undefined);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, "login-desktop.png") });
    if (await guestBtn.isVisible().catch(() => false)) {
      await guestBtn.click();
      await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => undefined);
    } else {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 90000 });
    }
    await page.locator('button:has-text("Start")').first().waitFor({ state: "visible", timeout: 25000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, "home-desktop.png") });
    const homeMs = Math.round(performance.now() - t0);
    record("Home route loads", !page.url().includes("/login"), `${homeMs} ms (url: ${page.url()})`);

    // 1. Check Header has no anxious "Pending sync" / "Syncing..." text
    const bodyTextHome = await page.locator("header").innerText().catch(() => "");
    const hasSyncAnxiety = /Pending sync|Syncing…/i.test(bodyTextHome);
    record("Header silent background sync", !hasSyncAnxiety, hasSyncAnxiety ? "Found sync pill in header" : "Clean");

    // 2. Check Rail renders 2D Strobi Canvas
    const railStrobi = await page.locator('button[aria-label*="Strobi"] canvas[aria-label*="Strobi"]').count();
    record("Rail renders 2D Strobi Canvas", railStrobi > 0, `count=${railStrobi}`);

    // 3. Test /notes: footer toolbar, Strobi mascot, Study in Tutor link, IndexedDB save/reload
    await page.goto(`${BASE_URL}/notes`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const skipTour = page.locator('button:has-text("Skip")').first();
    if (await skipTour.isVisible().catch(() => false)) {
      await skipTour.click().catch(() => undefined);
    }

    const newNoteBtn = page.getByRole("button", { name: /New note/i }).first();
    await newNoteBtn.waitFor({ state: "visible", timeout: 20000 }).catch(() => undefined);
    if (await newNoteBtn.isVisible().catch(() => false)) {
      await newNoteBtn.click();
    }

    const titleInput = page.locator('input[aria-label="Note title"]');
    await titleInput.waitFor({ state: "visible", timeout: 15000 }).catch(() => undefined);
    const hasNoteEditor = await titleInput.isVisible().catch(() => false);
    record("Notes editor opens", hasNoteEditor);

    if (hasNoteEditor) {
      await titleInput.fill("E2E Visual Test Note");
      const tiptap = page.locator(".tiptap").first();
      await tiptap.click();
      await tiptap.type("Testing footer toolbar, Strobi companion, and IndexedDB persistence.");
      await page.waitForTimeout(800);

      // Check footer toolbar buttons
      const hasH1 = await page.locator('button[aria-label="Heading 1"]').isVisible();
      const hasTools = await page.locator('button[aria-label="More formatting and study tools"]').isVisible();
      record("Notes footer toolbar rendered", hasH1 && hasTools, `H1=${hasH1}, Tools=${hasTools}`);

      // Check Study in Tutor inside + Tools
      await page.locator('button[aria-label="More formatting and study tools"]').click();
      await page.waitForTimeout(200);
      const studyInTutorVisible = await page.locator('a:has-text("Study in Tutor")').isVisible();
      record("Notes -> Study in Tutor link", studyInTutorVisible);

      // Check Strobi mascot popover
      const mascotBtn = page.locator('button[aria-label="Strobi study companion"]');
      await mascotBtn.click();
      await page.waitForTimeout(200);
      const mascotDialog = await page.locator('div[role="dialog"][aria-label="Strobi study companion"]').isVisible();
      record("Notes interactive Strobi mascot", mascotDialog);

      await page.screenshot({ path: path.join(OUT_DIR, "e2e-notes-desktop.png") });

      // Reload & verify persistence
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1000);
      const persistedTitle = await page.locator('input[aria-label="Note title"]').inputValue().catch(() => "");
      record("Notes IndexedDB persistence after reload", persistedTitle === "E2E Visual Test Note", `title="${persistedTitle}"`);
    }

    // 4. Test /code: Python runner, Stdin, File CRUD
    await page.goto(`${BASE_URL}/code`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const mainPyBtn = page.locator('button:has-text("main.py")').first();
    await mainPyBtn.waitFor({ state: "visible", timeout: 20000 });
    await mainPyBtn.click();
    await page.locator('span:has-text("python")').first().waitFor({ state: "visible", timeout: 5000 }).catch(() => undefined);

    // Verify Preview tab is hidden for Python (full-height Console)
    const previewTabCount = await page.locator('button:has-text("Preview")').count();
    record("Code Arena hides HTML Preview tab for Python", previewTabCount === 0, `previewTabs=${previewTabCount}`);

    // Click Stdin toggle
    const stdinBtn = page.locator('button:has-text("Stdin")').first();
    await stdinBtn.waitFor({ state: "visible", timeout: 5000 }).catch(() => undefined);
    if (await stdinBtn.isVisible().catch(() => false)) {
      await stdinBtn.click();
      await page.locator("#sq-stdin").waitFor({ state: "visible", timeout: 3000 }).catch(() => undefined);
    }
    const stdinBoxVisible = await page.locator("#sq-stdin").isVisible().catch(() => false);
    record("Code Arena Stdin input box", stdinBoxVisible);

    // Run main.py via Pyodide
    const runBtn = page.locator('button:has-text("Run")').first();
    await runBtn.click();
    await page.waitForFunction(
      () => {
        const log = document.querySelector('[role="log"][aria-label="Console"]');
        if (!log) return false;
        const txt = log.textContent || "";
        return txt.includes("[0, 1, 1, 2, 3, 5") || txt.includes("error") || txt.includes("Failed");
      },
      null,
      { timeout: 45000 }
    ).catch(() => undefined);

    const consoleText = await page.locator('[role="log"][aria-label="Console"]').innerText().catch(() => "");
    const pythonPassed = consoleText.includes("[0, 1, 1, 2, 3, 5");
    record("Code Arena Python execution output", pythonPassed, consoleText.slice(0, 120).replace(/\s+/g, " "));

    // File CRUD: Create + Rename + Delete
    await page.locator('button[aria-label="New file"]').click();
    await page.locator('input[aria-label="New file name"]').fill("e2e_crud.py");
    await page.locator('input[aria-label="New file name"]').press("Enter");
    await page.waitForTimeout(400);
    const createdVisible = await page.locator('button:has-text("e2e_crud.py")').first().isVisible().catch(() => false);
    record("Code Arena File Create", createdVisible);

    if (createdVisible) {
      await page.locator('button[aria-label="Rename e2e_crud.py"]').click();
      await page.locator('input[aria-label="Rename file"]').fill("e2e_renamed.py");
      await page.locator('input[aria-label="Rename file"]').press("Enter");
      await page.waitForTimeout(400);
      const renamedVisible = await page.locator('button:has-text("e2e_renamed.py")').first().isVisible().catch(() => false);
      record("Code Arena File Rename", renamedVisible);
    }

    await page.screenshot({ path: path.join(OUT_DIR, "e2e-code-desktop.png") });

    // 5. Test /tutor: Stages, Lesson Map, Mermaid DAG, BYOK Puter, Save Cheat-Sheet to Notes
    await page.goto(`${BASE_URL}/tutor`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.locator('button:has-text("1. PROBE")').waitFor({ state: "visible", timeout: 20000 }).catch(() => undefined);

    const hasProbeStage = await page.locator('button:has-text("1. PROBE")').isVisible().catch(() => false);
    const hasSolverTab = await page.locator('button:has-text("Smart Solver")').isVisible().catch(() => false);
    record("Active AI Tutor /tutor renders stages & tabs", hasProbeStage && hasSolverTab);

    // Open BYOK Router Modal and verify Puter option
    await page.locator('button[aria-label="BYOK Model Router Settings"]').click();
    await page.waitForTimeout(300);
    const puterText = await page.locator('text=Puter Cloud AI').first().isVisible().catch(() => false);
    record("Tutor BYOK Modal includes Puter Cloud AI", puterText);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // Switch to Lesson Map tab
    await page.locator('button:has-text("Lesson Map")').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, "e2e-tutor-desktop.png") });

    // 6. Mobile viewport check (390x844) on /notes
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/notes`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForTimeout(900);
    const noHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 2
    );
    record("Mobile (390px) no horizontal overflow on /notes", noHorizontalOverflow);
    await page.screenshot({ path: path.join(OUT_DIR, "e2e-notes-mobile.png") });

    await context.close();
  } finally {
    await browser.close();
  }

  console.log(`\nConsole errors: ${consoleErrors.length}, Page errors: ${pageErrors.length}`);
  if (consoleErrors.length) console.log("Console errors:", consoleErrors);
  if (pageErrors.length) console.log("Page errors:", pageErrors);

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed. Screenshots in ${OUT_DIR}`);
  if (failed.length > 0) process.exitCode = 1;
}

run().catch((err) => {
  console.error("E2E suite crashed:", err);
  process.exit(1);
});
