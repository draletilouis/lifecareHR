// Draws the app icons from the Lefori bracket mark (the paths in src/components/LeforiMark.tsx).
// Run with `node scripts/make-icons.mjs` after changing the mark; the files it writes are committed.
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const FRONT = "#4778BD";
const BACK = "#1A3862";
const mark = `<path fill="${FRONT}" d="M0 8.1h16v7.6H7.5v8.1H16v7.5H0z"/><path fill="${BACK}" d="M16 0h16v23.2H16v-7.5h8.5V7.5H16z"/>`;

/** The mark centred in a square, taking `share` of its width. */
function tile(share, transparent = false) {
  const pad = (32 / share - 32) / 2;
  const box = 32 + pad * 2;
  const background = transparent ? "" : `<rect x="${-pad}" y="${-pad}" width="${box}" height="${box}" fill="#fff"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${box} ${box}">${background}${mark}</svg>`;
}

const png = (svg, size, file) => sharp(Buffer.from(svg), { density: 1200 }).resize(size, size).png().toFile(file);

mkdirSync("public/icons", { recursive: true });
// Browser tab: the mark alone on a transparent background.
writeFileSync("src/app/icon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${mark}</svg>\n`);
// The approved taskbar preview uses a 34px mark in a 36px icon slot.
const taskbar = tile(34 / 36, true);
await Promise.all([
  png(tile(0.62), 180, "src/app/apple-icon.png"),
  png(taskbar, 192, "public/icons/lefori-34-192.png"),
  png(taskbar, 512, "public/icons/lefori-34-512.png"),
  // Android crops maskable icons to a circle, so the mark keeps inside the middle 80%.
  png(tile(0.5), 512, "public/icons/maskable-512.png"),
]);
console.log("Icons written.");
