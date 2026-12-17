import { test, expect } from "@playwright/test";

// What Chrome's install criteria and iOS "Add to Home Screen" need from the
// page: a linked manifest with a name, a start URL, standalone display and
// 192 plus 512 px icons that actually resolve, plus the Apple meta tags.
// A service worker is not required for install (Chrome 108 mobile, 112 desktop).
test("the study installs as a web app", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1, { timeout: 5_000 });
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBeTruthy();

  const res = await page.request.get(manifestHref!);
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.name).toBe("Evaluating Online Information");
  expect(manifest.short_name.length).toBeLessThanOrEqual(12);
  expect(manifest.start_url).toBe("/");
  expect(manifest.id).toBe("/");
  expect(manifest.display).toBe("standalone");
  expect(manifest.theme_color).toMatch(/^#/);
  expect(manifest.background_color).toMatch(/^#/);

  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toContain("192x192");
  expect(sizes).toContain("512x512");
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  for (const icon of manifest.icons) {
    const img = await page.request.get(icon.src);
    expect(img.ok(), `${icon.src} resolves`).toBe(true);
    expect(img.headers()["content-type"]).toContain("image/png");
  }

  await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", manifest.short_name);
  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').first().getAttribute("href");
  expect(appleIcon).toBeTruthy();
  expect((await page.request.get(appleIcon!)).ok()).toBe(true);
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
});
