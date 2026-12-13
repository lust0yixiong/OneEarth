import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const master = new URL("../docs/design-system/OneEarth-Design-System-1.6/02-Brand-Assets/", import.meta.url);
const originals = {
  "brand/OneEarth-lockup-light-transparent@1x.png": "02-Lockups/PNG/OneEarth-lockup-light-transparent@1x.png",
  "brand/OneEarth-lockup-dark-transparent@1x.png": "02-Lockups/PNG/OneEarth-lockup-dark-transparent@1x.png",
  "brand/OneEarth-lockup-light-transparent.svg": "02-Lockups/SVG/OneEarth-lockup-light-transparent.svg",
  "atlas/OneEarth.png": "02-Lockups/PNG/OneEarth-lockup-light-transparent@2x.png",
  "brand/OneEarth-wordmark-navy-red.svg": "03-Wordmarks/SVG/OneEarth-wordmark-navy-red.svg",
  "brand/OneEarth-wordmark-black-red.svg": "03-Wordmarks/SVG/OneEarth-wordmark-navy-red.svg",
  "brand/OneEarth-A02-line-refine-v15-black-512.png": "06-Line-Art-v15/PNG/OneEarth-A02-line-refine-v15-black-512.png",
  "brand/OneEarth-v15-horizontal-light.svg": "06-Line-Art-v15/Lockups/OneEarth-v15-horizontal-light.svg",
  "brand/OneEarth.ico": "04-App-Icons/OneEarth.ico",
  "favicon.ico": "04-App-Icons/OneEarth.ico",
};
const icons = ["brand/OneEarth-favicon-16.png", "brand/OneEarth-favicon-32.png", "apple-touch-icon.png"];
const assets = [...Object.keys(originals), ...icons];
const read = name => readFileSync(new URL("../public/" + name, import.meta.url));

test("release manifest covers each brand asset exactly once", () => {
  const remaining = new Set(assets);
  for (const line of read("brand/SHA256SUMS").toString().trimEnd().split(/\r?\n/)) {
    const match = /^([0-9a-f]{64})  public\/(.+)$/.exec(line);
    assert.ok(match, line);
    const [, digest, name] = match;
    assert.ok(remaining.delete(name), "Unexpected or duplicate asset " + name);
    assert.equal(createHash("sha256").update(read(name)).digest("hex"), digest, name);
  }
  assert.deepEqual([...remaining], []);
});

function checkPng(name, width, height) {
  const png = read(name);
  assert.ok(png.length >= 24, name);
  assert.equal(png.subarray(0, 16).toString("hex"), "89504e470d0a1a0a0000000d49484452", name);
  assert.equal(png.readUInt32BE(16), width, name);
  assert.equal(png.readUInt32BE(20), height, name);
  return png;
}

test("product and compatibility paths match the V1.6 design masters", () => {
  for (const [name, path] of Object.entries(originals)) {
    assert.ok(read(name).equals(readFileSync(new URL(path, master))), name);
  }
});

test("light and dark lockups retain their approved dimensions", () => {
  checkPng("atlas/OneEarth.png", 1706, 488);
  for (const theme of ["light", "dark"]) {
    checkPng(`brand/OneEarth-lockup-${theme}-transparent@1x.png`, 853, 244);
  }
});

test("site icon and extracted PNGs match the brand ICO", () => {
  const ico = read("brand/OneEarth.ico");
  assert.ok(ico.equals(read("favicon.ico")), "favicon.ico");
  assert.ok(ico.length >= 6, "Truncated brand/OneEarth.ico header");
  assert.equal(ico.readUInt32LE(0), 0x00010000, "brand/OneEarth.ico header");
  const end = 6 + 16 * ico.readUInt16LE(4);
  assert.ok(end <= ico.length, "Truncated ICO directory");
  const frames = new Map();
  for (let i = 6; i < end; i += 16) {
    const size = ico[i] || 256;
    assert.equal(ico[i + 1] || 256, size, "Non-square ICO frame " + size);
    assert.ok(!frames.has(size), "Duplicate ICO frame " + size);
    const start = ico.readUInt32LE(i + 12);
    const length = ico.readUInt32LE(i + 8);
    assert.ok(start >= end && length > 0 && start + length <= ico.length, "ICO frame " + size);
    frames.set(size, ico.subarray(start, start + length));
  }
  assert.deepEqual([...frames.keys()].sort((a, b) => a - b), [16, 24, 32, 48, 64, 128, 256]);
  for (const size of [16, 32, 256]) {
    const name = size === 256 ? "apple-touch-icon.png" : `brand/OneEarth-favicon-${size}.png`;
    assert.ok(frames.get(size)?.equals(checkPng(name, size, size)), name);
  }
});

test("HTML icon links and both GitHub themes use the current brand assets", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const path of ["favicon.ico", ...icons]) {
    assert.ok(html.includes('href="/' + path + '?v=1.6"'), path);
  }
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /<source media="\(prefers-color-scheme: dark\)" srcset="public\/brand\/OneEarth-lockup-dark-transparent@1x\.png"/);
  assert.match(readme, /<img [^>]*src="public\/brand\/OneEarth-lockup-light-transparent@1x\.png"/);
});
