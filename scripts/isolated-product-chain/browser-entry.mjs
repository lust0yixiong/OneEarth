import assert from "node:assert/strict";

// The inactive form stays mounted. Select the expected surface explicitly so a
// broken landing page cannot silently pass by falling back to the workspace.
export function questionControls(page, entry) {
  assert.ok(entry === "home" || entry === "chat");
  const home = entry === "home";
  return {
    input: page.getByRole("textbox", {name: home ? "研究问题" : "向 OneEarth 提问", exact: true}),
    send: page.getByRole("button", {name: home ? "发送研究问题" : "发送消息", exact: true}),
  };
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
