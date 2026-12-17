import { test, expect, type Page } from "@playwright/test";
import Database from "better-sqlite3";
import path from "node:path";
import { TASK_TOPICS } from "../src/lib/flow";

const DB_FILE = path.join(__dirname, "..", "data", "e2e.db");

// Answers every question on the page, whatever the content set asks.
async function answerAll(page: Page) {
  await page.locator('input[type="radio"]').first().waitFor();
  const names = await page
    .locator('input[type="radio"]')
    .evaluateAll((els) => [...new Set(els.map((el) => (el as HTMLInputElement).name))]);
  for (const name of names) {
    const scale = page.locator(`input[name="${name}"][value="4"]`);
    await ((await scale.count()) ? scale : page.locator(`input[name="${name}"]`)).first().check();
  }
  await page.getByTestId("survey-submit").click();
}
const fillPreSurvey = answerAll;
const fillRatingPage = answerAll;

async function finishPostSurveyAndDebrief(page: Page) {
  await page.locator("textarea").first().fill("The fact-check content was clear and easy to notice.");
  await page.locator('input[name="attention_check"][value="2"]').check();
  await page.getByTestId("survey-submit").click();
  await expect(page.getByTestId("prolific-return")).toBeVisible();
  // give the PATCH + final event flush a moment
  await page.waitForTimeout(4000);
}

function dbRows(pid: string) {
  const db = new Database(DB_FILE, { readonly: true });
  const participant = db.prepare("SELECT * FROM participants WHERE prolific_pid = ?").get(pid) as
    | { id: number; surface: string; modality: string; completed_at: string | null }
    | undefined;
  const events = participant
    ? (db
        .prepare("SELECT type, payload_json FROM events WHERE participant_id = ?")
        .all(participant.id) as { type: string; payload_json: string | null }[])
    : [];
  db.close();
  return { participant, events };
}

test("full session in serp:video condition", async ({ page }) => {
  const pid = "E2E-SERP-VIDEO";
  await page.goto(`/?PROLIFIC_PID=${pid}&forceCondition=serp:video`);
  await page.getByTestId("consent-check").check();
  await page.getByTestId("consent-btn").click();

  await expect(page).toHaveURL(/\/survey\/pre/);
  await fillPreSurvey(page);

  for (let i = 0; i < TASK_TOPICS.length; i++) {
    await expect(page).toHaveURL(new RegExp(`/task/${i}$`));
    await expect(page.getByTestId("shorts-unit-video")).toBeVisible();
    if (i === 0) {
      const third = page.getByTestId("serp-result").nth(2);
      await third.scrollIntoViewIfNeeded();
      await third.locator("a").click();
      await page.getByRole("button", { name: "Back to results" }).click();
    }
    const continueBtn = page.getByTestId("continue-btn");
    await expect(continueBtn).toBeEnabled({ timeout: 30_000 }); // 15 s dwell gate
    await continueBtn.click();
    await expect(page).toHaveURL(new RegExp(`/task/${i}\\?step=rate`));
    await fillRatingPage(page);
  }

  await expect(page).toHaveURL(/\/survey\/post/);
  await finishPostSurveyAndDebrief(page);

  const { participant, events } = dbRows(pid);
  expect(participant).toBeDefined();
  expect(participant!.surface).toBe("serp");
  expect(participant!.modality).toBe("video");
  expect(participant!.completed_at).not.toBeNull();
  const types = events.map((e) => e.type);
  expect(types.filter((t) => t === "unit_impression").length).toBeGreaterThanOrEqual(TASK_TOPICS.length);
  expect(types).toContain("study_complete");
  expect(types.filter((t) => t === "survey_submit").length).toBeGreaterThanOrEqual(7); // pre + 5 ratings + post
  const click = events.find((e) => e.type === "result_click");
  expect(click).toBeDefined();
  expect(JSON.parse(click!.payload_json!)).toMatchObject({ id: "r3", rank: 3, surface: "serp" });
  expect(types).toContain("result_impression");
});

test("full session in chat:carousel condition", async ({ page }) => {
  const pid = "E2E-CHAT-CAROUSEL";
  await page.goto(`/?PROLIFIC_PID=${pid}&forceCondition=chat:carousel`);
  await page.getByTestId("consent-check").check();
  await page.getByTestId("consent-btn").click();

  await expect(page).toHaveURL(/\/survey\/pre/);
  await fillPreSurvey(page);

  for (let i = 0; i < TASK_TOPICS.length; i++) {
    await expect(page).toHaveURL(new RegExp(`/task/${i}$`));
    await page.getByTestId("send-btn").click();
    await expect(page.getByTestId("shorts-unit-carousel")).toBeVisible({ timeout: 60_000 });
    const continueBtn = page.getByTestId("continue-btn");
    await expect(continueBtn).toBeVisible({ timeout: 90_000 }); // stream must finish
    await continueBtn.click();
    await expect(page).toHaveURL(new RegExp(`/task/${i}\\?step=rate`));
    await fillRatingPage(page);
  }

  await expect(page).toHaveURL(/\/survey\/post/);
  await finishPostSurveyAndDebrief(page);

  const { participant, events } = dbRows(pid);
  expect(participant).toBeDefined();
  expect(participant!.surface).toBe("chat");
  expect(participant!.modality).toBe("carousel");
  expect(participant!.completed_at).not.toBeNull();
  const types = events.map((e) => e.type);
  expect(types).toContain("chat_stream_done");
  expect(types.filter((t) => t === "unit_impression").length).toBeGreaterThanOrEqual(TASK_TOPICS.length);
});

test.describe("feed on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("full session in feed:video condition scrolls to the end and logs posts by id and rank", async ({ page }) => {
    const pid = "E2E-FEED-VIDEO";
    await page.goto(`/?PROLIFIC_PID=${pid}&forceCondition=feed:video`);
    await page.getByTestId("consent-check").check();
    await page.getByTestId("consent-btn").click();

    await expect(page).toHaveURL(/\/survey\/pre/);
    await fillPreSurvey(page);

    for (let i = 0; i < TASK_TOPICS.length; i++) {
      await expect(page).toHaveURL(new RegExp(`/task/${i}$`));
      const posts = page.getByTestId("feed-post");
      await expect(posts).toHaveCount(12);
      await expect(posts.nth(0)).toHaveAttribute("data-rank", "1");
      await expect(posts.nth(5)).toHaveAttribute("data-item-id", "unit");
      // no horizontal overflow at phone width
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      // scroll through the feed like a person would, so impressions and dwell fire
      for (let n = 0; n < 12; n++) {
        await posts.nth(n).scrollIntoViewIfNeeded();
        await page.waitForTimeout(150);
      }
      await expect(page.getByTestId("shorts-unit-video")).toBeVisible();
      const continueBtn = page.getByTestId("continue-btn");
      await continueBtn.scrollIntoViewIfNeeded();
      await expect(continueBtn).toBeEnabled({ timeout: 30_000 }); // 15 s dwell gate
      await continueBtn.click();
      await expect(page).toHaveURL(new RegExp(`/task/${i}\\?step=rate`));
      await fillRatingPage(page);
    }

    await expect(page).toHaveURL(/\/survey\/post/);
    await finishPostSurveyAndDebrief(page);

    const { participant, events } = dbRows(pid);
    expect(participant).toBeDefined();
    expect(participant!.surface).toBe("feed");
    expect(participant!.modality).toBe("video");
    expect(participant!.completed_at).not.toBeNull();
    const types = events.map((e) => e.type);
    expect(types).toContain("feed_end_reached");
    expect(types.filter((t) => t === "unit_impression").length).toBeGreaterThanOrEqual(TASK_TOPICS.length);
    expect(types.filter((t) => t === "task_complete").length).toBe(TASK_TOPICS.length);

    const impressions = events
      .filter((e) => e.type === "post_impression")
      .map((e) => JSON.parse(e.payload_json!) as { id: string; rank: number; stance: string; surface: string });
    expect(impressions.length).toBeGreaterThanOrEqual(TASK_TOPICS.length * 12);
    expect(impressions.every((p) => p.surface === "feed")).toBe(true);
    expect(impressions.find((p) => p.id === "unit")).toMatchObject({ rank: 6, stance: "unit" });
    expect(impressions.find((p) => p.id === "p1")).toMatchObject({ rank: 1, stance: "filler" });
    const dwells = events.filter((e) => e.type === "post_dwell").map((e) => JSON.parse(e.payload_json!) as { ms: number });
    expect(dwells.length).toBeGreaterThan(0);
    expect(dwells.every((d) => d.ms >= 0)).toBe(true);
  });
});
