#!/usr/bin/env node
// Guards a study deployment against going out with placeholder content.
import { demoDir, setDir } from "./lib/paths.mjs";

if (setDir === demoDir) {
  console.error("private/packs is missing, so this would deploy placeholder content. Nothing was deployed.");
  process.exit(1);
}
console.log(`deploying with content from ${setDir}`);
