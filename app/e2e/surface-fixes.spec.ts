import { test, expect, type Page } from "@playwright/test";

const ADMIN_KEY = "e2e-admin-key"; // matches webServer env in playwright.config.ts

async function toFirstTask(page: Page, condition: string) {
  await page.goto(`/?test=true&key=${ADMIN_KEY}&condition=${condition}`);
  await page.getByTestId("test-skip").click();
  await page.waitForURL(/\/survey\/pre/);
  await page.getByTestId("survey-submit").click();
  await page.waitForURL(/\/task\/0$/);
}

const surfaces = [
  {
    surface: "serp",
    back: "Back to results",
    opener: (page: Page) => page.getByTestId("serp-result").first().locator("a"),
  },
  {
    surface: "feed",
    back: "Back to feed",
    opener: (page: Page) => page.getByTestId("feed-post").first().getByRole("button", { name: "Comment", exact: true }),
  },
] as const;

for (const { surface, back, opener } of surfaces) {
  test(`the ${surface} modal takes focus, keeps it, closes on Escape and gives focus back`, async ({ page }) => {
    await toFirstTask(page, `${surface}:video`);
    const trigger = opener(page);
    await trigger.focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByTestId("locked-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("role", "dialog");
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toHaveAccessibleName(/disabled in this study/);

    const backBtn = dialog.getByRole("button", { name: back });
    await expect(backBtn).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(backBtn).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(backBtn).toBeFocused();

    // a click on the text must not cost the keyboard its Escape
    await dialog.locator("p").click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

// A dwell span closes when the tab is hidden. It has to leave in that hide's
// own beacon, since a closed tab never reaches the next 3 s flush.
test("hiding the tab sends the open dwell span in the same beacon", async ({ page }) => {
  await toFirstTask(page, "feed:video");
  const first = page.getByTestId("feed-post").first();
  await expect(first).toBeVisible();
  await page.waitForTimeout(500); // let the observer open the span

  const types = await page.evaluate(async () => {
    const bodies: Blob[] = [];
    navigator.sendBeacon = (_url, data) => {
      bodies.push(data as Blob);
      return true;
    };
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    const texts = await Promise.all(bodies.map((b) => b.text()));
    return texts.flatMap((t) => (JSON.parse(t).events as { type: string }[]).map((e) => e.type));
  });
  expect(types).toContain("post_dwell");
});
