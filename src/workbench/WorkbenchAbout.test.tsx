import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchAbout } from "./WorkbenchAbout";

const render = (active: boolean) => renderToStaticMarkup(
  <WorkbenchAbout active={active} open={false} onOpenChange={() => {}} applicationVersion="0.4.2" />,
);

test("about on the landing view is a named native dialog with the original text and separate versions", () => {
  const html = render(true);
  const opener = html.match(/<button[^>]+aria-haspopup="dialog"[^>]+aria-controls="([^"]+)"/);
  const dialog = html.match(/<dialog[^>]+id="([^"]+)"[^>]+aria-labelledby="([^"]+)"[^>]*>/);
  assert.ok(opener && dialog);
  const icons = html.match(/<svg\b[^>]*>/g) ?? [];
  assert.equal(icons.length, 2);
  for (const icon of icons) {
    assert.match(icon, /\bwidth="17"/);
    assert.match(icon, /\bheight="17"/);
    assert.match(icon, /\bstroke-width="1\.7"/);
  }
  assert.equal(opener[1], dialog[1]);
  assert.ok(html.includes(`<h3 id="${dialog[2]}">关于 OneEarth</h3>`));
  assert.doesNotMatch(dialog[0], /\sopen(?:[\s=>])/);
  assert.equal((html.match(/aria-label="关闭"/g) || []).length, 1);
  assert.match(html, /<p>让地球成为一个整体，可被理解，可被计算。<\/p>/);
  assert.match(html, /<p>数据是核心，研究是目的，AI 是实现方式。[^<]+<\/p>/);
  assert.match(html, /OneEarth 0\.4\.2 · 设计系统 V2\.1 · 字体 Inter（SIL OFL 1\.1）/);
  assert.doesNotMatch(html, /Solar System Scope/);
});

test("another workspace view cannot open the landing about dialog", () => {
  assert.doesNotMatch(render(false), /aria-haspopup="dialog"/);
});
