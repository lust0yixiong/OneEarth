import assert from "node:assert/strict";

// The inactive form stays mounted. Select the expected surface explicitly so a
// broken landing page cannot silently pass by falling back to the workspace.
export function questionControls(page, entry) {
  assert.ok(entry === "home" || entry === "chat");
  const home = entry === "home";
  // Desktop reuses the composer across entry and workspace. Check its owning surface.
  const shell = page.locator(home ? ".oe-shell[data-desktop-entry][data-global]" : ".oe-shell:not([data-global])");
  const input = shell.getByRole("textbox", {name: "向 OneEarth 提问", exact: true});
  const send = shell.getByRole("button", {name: "发送消息", exact: true});
  return home ? {
    input: input.or(page.getByRole("textbox", {name: "研究问题", exact: true})),
    send: send.or(page.getByRole("button", {name: "发送研究问题", exact: true})),
  } : {input, send};
}

export async function openQuestion(page, url) {
  const target = new URL(url);
  const entry = target.search || target.hash ? "chat" : "home";
  await page.goto(target.href);
  const controls = questionControls(page, entry);
  await controls.input.waitFor({state: "visible"});
  assert.equal(await questionControls(page, entry === "home" ? "chat" : "home").input.count(), 0);
  return {entry, ...controls};
}
