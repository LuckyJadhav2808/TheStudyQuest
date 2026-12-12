import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL || "http://localhost:3099";
const OUT_DIR = path.resolve("screenshots/e2e");
const BRAVE_EXE = "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe";

const results = [];
function record(name, passed, detail = "") {
  results.push({ name, passed, detail });
  console.log(`[${passed ? "PASS" : "FAIL"}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({
    executablePath: BRAVE_EXE,
    headless: true,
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
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    page.on("pageerror", (e) => { pageErrors.push(e.message); });

    // Guest login
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const guestBtn = page.locator('button:has-text("Start studying"), button:has-text("Continue without an account")').first();
    await guestBtn.waitFor({ state: "visible", timeout: 20000 });
    await guestBtn.click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => undefined);

    // Go to /tutor
    await page.goto(`${BASE_URL}/tutor`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.locator('button:has-text("Start Stage 1: Probe")').waitFor({ state: "visible", timeout: 20000 });

    // 1. Click Start Stage 1: Probe
    await page.locator('button:has-text("Start Stage 1: Probe")').click();
    await page.locator('text=Diagnostic Probe').first().waitFor({ state: "visible", timeout: 30000 });
    const probeCount = await page.locator('text=Diagnostic Probe').count();
    record("Stage 1 PROBE generates ProbeCards", probeCount >= 1, `cards=${probeCount}`);

    // 2. Answer first ProbeCard (select option 0 + write reasoning + Submit Diagnosis)
    const firstProbeContainer = page.locator('div:has(> div > span:has-text("Diagnostic Probe"))').first();
    await firstProbeContainer.locator("button").nth(0).click();
    await firstProbeContainer.locator("textarea").fill("Because state transitions depend on prerequisite invariants.");
    await firstProbeContainer.locator('button:has-text("Submit Diagnosis")').click();
    await firstProbeContainer.locator("span.num").waitFor({ state: "visible", timeout: 30000 });
    const probeScore = await firstProbeContainer.locator("span.num").innerText().catch(() => "");
    record("ProbeCard grades choice + reasoning", /\d+%/.test(probeScore), `score=${probeScore}`);
    await page.screenshot({ path: path.join(OUT_DIR, "e2e-tutor-probe-response.png") });

    // 3. Click Build Plan DAG
    await page.locator('button:has-text("Build Plan DAG")').click();
    await page.locator('text=Dependency Lesson Map (DAG)').waitFor({ state: "visible", timeout: 15000 });
    const dagSteps = await page.locator('button:has-text("Step 1")').count();
    record("Stage 2 PLAN renders Dependency Lesson Map", dagSteps >= 1, `steps=${dagSteps}`);

    // 4. Click Start Teaching Path -> Stage 3 TEACH (PredictCard)
    await page.locator('button:has-text("Start Teaching Path")').click();
    await page.locator('text=Predict → Explain → Check').first().waitFor({ state: "visible", timeout: 30000 });
    const hasPredict = await page.locator('text=Predict → Explain → Check').first().isVisible();
    record("Stage 3 TEACH generates PredictCard", hasPredict);

    // 5. Switch to Smart Solver and test Dual-Loop Solve response
    await page.locator('button:has-text("Smart Solver")').click();
    const solverInput = page.locator('input[placeholder*="derivation"]');
    await solverInput.fill("Differentiate x^2 + 3*x");
    await page.locator('button:has-text("Dual-Loop Solve")').click();
    await page.locator('text=Solve & Verify Loop Output').waitFor({ state: "visible", timeout: 45000 });
    const solverText = await page.locator('div:has(> div > p:has-text("Solve & Verify Loop Output"))').innerText().catch(() => "");
    record("Dual-Loop Smart Solver renders response", solverText.length > 30, solverText.slice(0, 140).replace(/\s+/g, " "));
    await page.screenshot({ path: path.join(OUT_DIR, "e2e-tutor-solver-response.png") });

    await context.close();
  } finally {
    await browser.close();
  }

  console.log(`\nConsole errors: ${consoleErrors.length}, Page errors: ${pageErrors.length}`);
  if (consoleErrors.length) console.log("Console errors:", consoleErrors);
  if (pageErrors.length) console.log("Page errors:", pageErrors);
  const failed = results.filter((r) => !r.passed);
  if (failed.length > 0) process.exitCode = 1;
}

run().catch((e) => {
  console.error("Tutor verify crashed:", e);
  process.exit(1);
});
