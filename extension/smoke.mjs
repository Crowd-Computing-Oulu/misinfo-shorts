#!/usr/bin/env node
// Automated smoke test: loads the built extension into Chromium and verifies the
// unit injects on a matching Google query (served as a stubbed SERP, since live
// google.com bot-blocks automation) and stays absent on an unrelated query.
// Run `node build.mjs` first. Usage: node smoke.mjs
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFileSync } from "node:fs";

const ext = path.join(path.dirname(fileURLToPath(import.meta.url)), "dist");
const first = JSON.parse(readFileSync(path.join(ext, "packs", "index.json"), "utf8")).packs[0];
const { query } = JSON.parse(readFileSync(path.join(ext, "packs", first, "pack.json"), "utf8"));
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const page = await ctx.newPage();
await page.route("https://www.google.com/search*", (route) =>
  route.fulfill({
    contentType: "text/html",
    body: '<html><body><div id="center_col"><div id="search"><p>stub results</p></div></div></body></html>',
  })
);
await page.goto(`https://www.google.com/search?q=${encodeURIComponent(query)}`);
try {
  await page.waitForSelector("[data-misinfo-shorts-unit]", { timeout: 10000 });
  const info = await page.evaluate(() => {
    const el = document.querySelector("[data-misinfo-shorts-unit]");
    return {
      pack: el.getAttribute("data-misinfo-shorts-unit"),
      hasShadow: !!el.shadowRoot,
      hasVideo: !!el.shadowRoot?.querySelector("video"),
    };
  });
  console.log("UNIT INJECTED OK", JSON.stringify(info));
} catch {
  console.log("UNIT NOT FOUND");
  process.exitCode = 1;
}
const page2 = await ctx.newPage();
await page2.route("https://www.google.com/search*", (route) =>
  route.fulfill({ contentType: "text/html", body: '<html><body><div id="search"></div></body></html>' })
);
await page2.goto("https://www.google.com/search?q=weather+today");
await page2.waitForTimeout(2000);
const negative = await page2.locator("[data-misinfo-shorts-unit]").count();
console.log("negative case injected:", negative);
if (negative > 0) process.exitCode = 1;
await ctx.close();
