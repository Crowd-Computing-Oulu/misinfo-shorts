import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import path from "node:path";
import { TASK_TOPICS } from "../src/lib/flow";

const DB_FILE = path.join(__dirname, "..", "data", "e2e.db");
const ADMIN_KEY = "e2e-admin-key"; // matches webServer env in playwright.config.ts

function counts() {
  if (!existsSync(DB_FILE)) return { participants: 0, events: 0 };
  const db = new Database(DB_FILE, { readonly: true });
  const participants = (db.prepare("SELECT COUNT(*) AS n FROM participants").get() as { n: number }).n;
  const events = (db.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n;
  db.close();
  return { participants, events };
}

test("test mode walks the whole flow and records nothing", async ({ page }) => {
  const before = counts();

  await page.goto(`/?test=true&key=${ADMIN_KEY}&condition=serp:video`);
  const banner = page.getByTestId("test-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("serp × video");

  await page.getByTestId("test-skip").click();
  await expect(page).toHaveURL(/\/survey\/pre/);

  // prefilled: the form submits without a single answer being filled in
  await page.getByTestId("survey-submit").click();
  await expect(page).toHaveURL(/\/task\/0/);

  for (let i = 0; i < TASK_TOPICS.length; i++) {
    await expect(page).toHaveURL(new RegExp(`/task/${i}$`));
    // skipping bypasses the dwell gate on the continue button
    await page.getByTestId("test-skip").click();
    await expect(page).toHaveURL(new RegExp(`/task/${i}\\?step=rate`));
    await page.getByTestId("survey-submit").click();
  }

  await expect(page).toHaveURL(/\/survey\/post/);
  await expect(page.getByTestId("test-banner")).toBeVisible();
  await page.getByTestId("survey-submit").click();

  await expect(page).toHaveURL(/\/debrief/);
  await expect(page.getByTestId("prolific-return")).toBeVisible();
  // the debrief fires the completion PATCH and the logger flushes every 3 s
  await page.waitForTimeout(5000);

  expect(counts()).toEqual(before);

  // exiting drops back to a normal, unprefilled entry page
  await page.getByTestId("test-exit").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("test-banner")).toHaveCount(0);
  await expect(page.getByTestId("consent-check")).not.toBeChecked();
});

test("the task banner links every topic and jumps between them", async ({ page }) => {
  await page.goto(`/?test=true&key=${ADMIN_KEY}&condition=serp:video`);
  await page.getByTestId("test-skip").click();
  await page.getByTestId("survey-submit").click();
  await expect(page).toHaveURL(/\/task\/0$/);

  const topics = page.getByTestId("test-topic");
  await expect(topics).toHaveCount(TASK_TOPICS.length);
  await expect(topics.nth(0)).toHaveAttribute("aria-current", "page");

  // every pack has the same kind of video, so the test order is TASK_TOPICS order
  const target = 3;
  await topics.nth(target).click();
  await expect(page).toHaveURL(new RegExp(`/task/${target}$`));
  await expect(topics.nth(target)).toHaveAttribute("aria-current", "page");
  await expect(topics.nth(0)).not.toHaveAttribute("aria-current", "page");

  // the rating screen keeps the links, so a jump works from there too
  await page.getByTestId("test-skip").click();
  await expect(page).toHaveURL(new RegExp(`/task/${target}\\?step=rate`));
  await expect(page.getByTestId("test-topic")).toHaveCount(TASK_TOPICS.length);
});

test("a tester can leave a note that lands on the admin page under the right condition", async ({ page }) => {
  await page.goto(`/?test=true&key=${ADMIN_KEY}&condition=chat:carousel`);
  await page.getByTestId("test-skip").click();
  await page.getByTestId("survey-submit").click();
  await expect(page).toHaveURL(/\/task\/0$/);

  // the panel opens from the banner and knows the screen it is on
  await page.getByTestId("test-feedback-toggle").click();
  const panel = page.getByTestId("test-feedback");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("chat × carousel");
  await expect(panel).toContainText(TASK_TOPICS[0]);
  await expect(page.getByTestId("test-feedback-send")).toBeDisabled();

  const note = `E2E note ${Date.now()}: the second card overlaps the answer`;
  await page.getByTestId("test-feedback-text").fill(note);
  await page.getByTestId("test-feedback-send").click();
  await expect(page.getByTestId("test-feedback-status")).toContainText("Saved");
  await expect(page.getByTestId("test-feedback-text")).toHaveValue("");

  // without the cookie the route is closed
  const context = await page.context().browser()!.newContext();
  const anon = await context.request.post("/api/feedback", { data: { text: "sneaky" } });
  expect(anon.status()).toBe(401);
  await context.close();

  // admin lists it with condition and screen, and the bin removes it after a confirmation
  await page.goto(`/admin?key=${ADMIN_KEY}`);
  const row = page.getByTestId("admin-feedback-row").filter({ hasText: note });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("chat:carousel");
  await expect(row).toContainText(TASK_TOPICS[0]);
  await expect(row).toContainText("/task/0");

  page.once("dialog", (d) => d.dismiss());
  await row.getByTestId("admin-delete-feedback").click();
  await expect(row).toHaveCount(1);
  page.once("dialog", (d) => d.accept());
  await row.getByTestId("admin-delete-feedback").click();
  await expect(row).toHaveCount(0);
});

test("the flag alone does nothing without the admin key", async ({ page }) => {
  await page.goto("/?test=true&condition=serp:video");
  await expect(page.getByTestId("consent-check")).toBeVisible();
  await expect(page.getByTestId("test-banner")).toHaveCount(0);
  await expect(page.getByTestId("consent-check")).not.toBeChecked();
});

test("admin lists a test link for every condition", async ({ page }) => {
  await page.goto(`/admin?key=${ADMIN_KEY}`);
  await expect(page.locator('a[href*="test=true"]')).toHaveCount(12);
});
