import { test, expect, devices, type Page } from "@playwright/test";

const ADMIN_KEY = "e2e-admin-key"; // matches webServer env in playwright.config.ts

// Every participant screen at a phone width. iPhone 14 is 390 px wide, the
// narrowest common phone, and most participants arrive on a phone.
test.use({ ...devices["iPhone 14"] });

// Elements whose box ends past the right edge of the viewport. The global
// overflow-x: hidden masks the page-level symptom, so this looks at the boxes
// themselves. Anything inside a horizontal scroll container is meant to
// extend, so those are skipped.
async function pokingOut(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const out: string[] = [];
    const scrolls = (el: Element) => {
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        const o = getComputedStyle(n).overflowX;
        if (o === "auto" || o === "scroll") return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > vw + 0.5 || r.left < -0.5) && !scrolls(el)) {
        out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} ${Math.round(r.left)}..${Math.round(r.right)}`);
      }
    }
    return out;
  });
}

async function fitsTheScreen(page: Page, label: string) {
  expect(await pokingOut(page), `${label}: elements past the viewport edge`).toEqual([]);
  const widths = await page.evaluate(() => ({
    vw: window.innerWidth,
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(widths.doc, `${label}: document scroll width`).toBeLessThanOrEqual(widths.vw);
  expect(widths.body, `${label}: body scroll width`).toBeLessThanOrEqual(widths.vw);
}

async function toFirstTask(page: Page, condition: string) {
  await page.goto(`/?test=true&key=${ADMIN_KEY}&condition=${condition}`);
  await page.getByTestId("test-skip").click();
  await page.waitForURL(/\/survey\/pre/);
  await page.getByTestId("survey-submit").click();
  await page.waitForURL(/\/task\/0$/);
}

test("the flow screens fit a phone, the consent text flows, and the scale stays on one row", async ({ page }) => {
  await page.goto(`/?test=true&key=${ADMIN_KEY}&condition=serp:video`);
  await expect(page.getByTestId("test-banner")).toBeVisible();
  await fitsTheScreen(page, "entry");

  // the consent text is part of the page, not a scroll box a thumb has to find
  const consent = page.getByTestId("consent-text");
  const box = await consent.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  expect(box.scroll, "consent box scrolls inside itself").toBeLessThanOrEqual(box.client + 1);

  await page.getByTestId("test-skip").click();
  await page.waitForURL(/\/survey\/pre/);
  await fitsTheScreen(page, "pre-survey");

  // every 7-point scale is one row of seven equal boxes, with the anchors underneath
  const groups = page.getByRole("radiogroup");
  expect(await groups.count()).toBeGreaterThan(0);
  for (const group of await groups.all()) {
    const boxes = await group.locator("label").evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), width: Math.round(r.width) };
      })
    );
    expect(boxes).toHaveLength(7);
    expect(new Set(boxes.map((b) => b.top)).size, "scale wraps onto a second row").toBe(1);
    expect(Math.max(...boxes.map((b) => b.width)) - Math.min(...boxes.map((b) => b.width))).toBeLessThanOrEqual(1);
    await expect(group.locator("..").getByTestId("likert-anchors")).toBeVisible();
  }

  await page.getByTestId("survey-submit").click();
  await page.waitForURL(/\/task\/0$/);
  await page.getByTestId("test-skip").click();
  await page.waitForURL(/step=rate/);
  await fitsTheScreen(page, "rate");
  for (let i = 1; i < 5; i++) {
    await page.getByTestId("survey-submit").click();
    await page.waitForURL(new RegExp(`/task/${i}$`));
    await page.getByTestId("test-skip").click();
    await page.waitForURL(new RegExp(`/task/${i}\\?step=rate`));
  }
  await page.getByTestId("survey-submit").click();
  await page.waitForURL(/\/survey\/post/);
  await fitsTheScreen(page, "post-survey");

  await page.getByTestId("survey-submit").click();
  await page.waitForURL(/\/debrief/);
  await fitsTheScreen(page, "debrief");
  // the debrief asks people to follow the fact-check links, so they must look like links
  const links = page.getByTestId("debrief-link");
  await expect(links).toHaveCount(5);
  for (const link of await links.all()) {
    const deco = await link.evaluate((el) => getComputedStyle(el).textDecorationLine);
    expect(deco, "debrief link is not underlined").toContain("underline");
  }
});

for (const surface of ["serp", "chat", "feed"] as const) {
  test(`the ${surface} task screen fits a phone with the video unit in view`, async ({ page }) => {
    await toFirstTask(page, `${surface}:video`);
    if (surface === "chat") {
      await page.getByTestId("send-btn").click();
      await page.getByText("Why am I seeing this?").waitFor({ timeout: 60_000 });
    }
    if (surface === "feed") await page.locator('article[data-rank="6"]').scrollIntoViewIfNeeded();
    await expect(page.getByText("Why am I seeing this?")).toBeVisible();
    await fitsTheScreen(page, surface);
  });
}

// A portrait filler photo keeps its own ratio at phone width. The pack comes
// from the first photo's address, and the post from that pack's served
// pack.json, so the test follows whatever the pool and the feeds hold.
test("a portrait feed photo keeps its ratio and the feed does not scroll sideways", async ({ page }) => {
  await toFirstTask(page, "feed:video");
  const firstPhoto = page.locator('[data-testid="feed-post"] img').first();
  await firstPhoto.waitFor();
  const src = (await firstPhoto.getAttribute("src")) ?? "";
  const packId = /^\/packs\/([^/]+)\/feed\//.exec(src)?.[1];
  expect(packId, `pack id from ${src}`).toBeTruthy();

  const res = await page.request.get(`/packs/${packId}/pack.json`);
  expect(res.ok()).toBe(true);
  const pack = (await res.json()) as {
    feed: { id: string; kind: string; width?: number; height?: number }[];
  };
  const portrait = pack.feed.find((i) => i.kind === "post" && i.width && i.height && i.height > i.width);
  expect(portrait, `a portrait post in ${packId}`).toBeTruthy();
  const { id, width, height } = portrait as { id: string; width: number; height: number };

  const img = page.locator(`article[data-item-id="${id}"] img`);
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  const box = await img.boundingBox();
  expect(box, "photo box").not.toBeNull();
  const rendered = box!.width / box!.height;
  const expected = width / height;
  expect(Math.abs(rendered - expected) / expected, `rendered ${rendered.toFixed(3)} against ${expected.toFixed(3)}`).toBeLessThan(0.01);
  await fitsTheScreen(page, "feed with a portrait photo");
});

test("the admin fits a phone, with wide tables scrolling inside themselves", async ({ page }) => {
  await page.goto(`/admin?key=${ADMIN_KEY}`);
  await expect(page.locator("h1")).toHaveText("Study admin");
  await fitsTheScreen(page, "admin");
});
