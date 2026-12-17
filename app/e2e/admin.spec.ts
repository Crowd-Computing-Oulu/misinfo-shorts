import { test, expect, type Page } from "@playwright/test";

const ADMIN_KEY = "e2e-admin-key"; // matches webServer env in playwright.config.ts

// Creates a real participant through the public API (same cookie jar as the
// page) and submits one survey so there is something to inspect.
async function seedParticipant(page: Page, pid: string) {
  const res = await page.request.post("/api/participant", {
    data: { pid, force: { surface: "serp", modality: "video" } },
  });
  expect(res.ok()).toBe(true);
  const survey = await page.request.post("/api/survey", {
    data: { name: "pre", answers: { age: "25-34", scale_1: "4" } },
  });
  expect(survey.ok()).toBe(true);
}

test("test-run links open in a new tab", async ({ page }) => {
  await page.goto(`/admin?key=${ADMIN_KEY}`);
  const links = page.locator('a[href*="test=true"]');
  await expect(links).toHaveCount(12);
  for (const link of await links.all()) await expect(link).toHaveAttribute("target", "_blank");
});

test("a participant can be inspected and then deleted after confirming", async ({ page }) => {
  const pid = `E2E-ADMIN-${Date.now()}`;
  await seedParticipant(page, pid);

  // a wrong key must not delete anything
  const forbidden = await page.request.delete(`/api/admin/participant/1?key=wrong`);
  expect(forbidden.status()).toBe(404);

  await page.goto(`/admin?key=${ADMIN_KEY}`);
  const row = page.locator("tr", { hasText: pid });
  await expect(row).toHaveCount(1);
  await row.getByTestId("admin-view").click();

  // the inspect page shows the survey answers and the raw log
  await expect(page).toHaveURL(/\/admin\/participant\/\d+/);
  await expect(page.getByText(pid)).toBeVisible();
  await expect(page.getByTestId("survey-pre")).toContainText("25-34");
  await expect(page.getByTestId("event-log")).toContainText("survey_submit");

  // back on the list: dismissing the dialog keeps the row, accepting removes it
  await page.goto(`/admin?key=${ADMIN_KEY}`);
  page.once("dialog", (d) => d.dismiss());
  await row.getByTestId("admin-delete").click();
  await expect(row).toHaveCount(1);

  page.once("dialog", (d) => {
    expect(d.message()).toContain(pid);
    d.accept();
  });
  await row.getByTestId("admin-delete").click();
  await expect(row).toHaveCount(0);
});

// WCAG contrast between an element's text colour and the nearest painted
// background behind it. The admin used to pin dark text inline with no
// background of its own, so in dark mode the body's near-black showed through.
async function contrastOf(page: Page, selector: string) {
  const el = page.locator(selector).first();
  await expect(el, `${selector} is on the page`).toBeAttached({ timeout: 5_000 });
  return el.evaluate((el) => {
    const parse = (c: string) => {
      const m = (c.match(/[\d.]+/g) ?? []).map(Number);
      return { r: m[0] ?? 0, g: m[1] ?? 0, b: m[2] ?? 0, a: m[3] ?? 1 };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const fg = parse(getComputedStyle(el).color);
    let node: Element | null = el;
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    while (node) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c.a > 0) {
        bg = c;
        break;
      }
      node = node.parentElement;
    }
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`admin text stays readable in ${scheme} mode`, async ({ page }) => {
    const pid = `E2E-CONTRAST-${scheme}-${Date.now()}`;
    await seedParticipant(page, pid);
    await page.emulateMedia({ colorScheme: scheme });

    await page.goto(`/admin?key=${ADMIN_KEY}`);
    for (const sel of ["h1", "main p", "[data-testid=admin-hint]", "a[href*='test=true']", "th", "td"]) {
      expect(await contrastOf(page, sel), `${sel} in ${scheme} mode`).toBeGreaterThanOrEqual(4.5);
    }

    await page.locator("tr", { hasText: pid }).getByTestId("admin-view").click();
    await expect(page).toHaveURL(/\/admin\/participant\/\d+/);
    for (const sel of ["h1", "main p a", "th", "td", "[data-testid=event-log] td"]) {
      expect(await contrastOf(page, sel), `participant ${sel} in ${scheme} mode`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("cell balance is folded away until asked for", async ({ page }) => {
  await page.goto(`/admin?key=${ADMIN_KEY}`);
  const fold = page.getByTestId("admin-cells");
  const summary = fold.locator("summary");
  await expect(summary).toContainText("Cell balance");
  await expect(summary).toContainText(/assigned \d+–\d+ per cell/);
  await expect(fold.locator("table")).toBeHidden();

  await summary.click();
  await expect(fold.locator("table")).toBeVisible();
  await expect(fold.locator("tbody tr")).toHaveCount(12);
});
