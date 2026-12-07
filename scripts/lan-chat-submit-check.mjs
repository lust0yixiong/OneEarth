import assert from "node:assert/strict";
import {once} from "node:events";
import {networkInterfaces} from "node:os";
import {resolve} from "node:path";
import express from "express";
import {chromium, webkit} from "playwright-core";
import {accessGuard, workbenchLan} from "../server/access.ts";

const lan = workbenchLan(process.env.ONEEARTH_LAN_TEST_INTERFACE, networkInterfaces());
assert.ok(lan, "Set ONEEARTH_LAN_TEST_INTERFACE to an interface with one private IPv4 address.");
const dist = resolve(process.argv[2] ?? "dist");
const answer = "工作台已收到同源提交。";
const submissions = [];

const app = express();
app.use((_req, res, next) => {
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.use(accessGuard("", lan));
app.get("/api/models/deepseek/tools", (_req, res) => res.json({configured:false, defaults:{}}));
app.post("/api/ag-ui", express.json(), (req, res) => {
  const {threadId, runId, messages} = req.body;
  submissions.push({origin:req.get("origin"), question:messages.at(-1).content});
  if (messages.at(-1).content === "检查入口拒绝提示") {
    res.status(403).json({error:"Fixture rejection"});
    return;
  }
  const frames = [
    {type:"RUN_STARTED", threadId, runId, protocolVersion:"1.0"},
    {type:"TEXT_MESSAGE_START", messageId:runId, role:"assistant"},
    {type:"TEXT_MESSAGE_CONTENT", messageId:runId, delta:answer},
    {type:"TEXT_MESSAGE_END", messageId:runId},
    {type:"RUN_FINISHED", threadId, runId, result:{oneearth:{version:1, messageId:runId, response:{message:answer}}}},
  ];
  res.type("text/event-stream").end(frames.map(frame => "data: " + JSON.stringify(frame) + "\n\n").join(""));
});
app.use("/api", (_req, res) => res.status(404).json({error:"No fixture data"}));
app.use(express.static(dist));

const server = app.listen(0, lan.address);
await once(server, "listening");
const origin = "http://" + lan.address + ":" + server.address().port;
try {
  for (const engine of [webkit, chromium]) {
    const executablePath = engine === chromium ? process.env.CHROME_BIN : undefined;
    const viewport = engine === webkit ? {width:390, height:844} : {width:1366, height:900};
    const browser = await engine.launch({executablePath});
    try {
      const page = await browser.newPage({viewport, isMobile:engine===webkit, hasTouch:engine===webkit});
      page.setDefaultTimeout(12000);
      await page.route(/^https?:\/\//, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await page.goto(origin, {waitUntil:"domcontentloaded"});
      const input = page.getByRole("textbox", {name:"向 OneEarth 提问", exact:true});
      const open = page.getByRole("button", {name:"打开 Chat", exact:true});
      await input.or(open).first().waitFor();
      if (!await input.isVisible()) await open.click();

      const submit = async (question) => {
        await input.fill(question);
        const posted = page.waitForResponse(response => response.url() === origin + "/api/ag-ui");
        await input.press("Enter");
        return posted;
      };
      const accepted = await submit("检查局域网首问");
      assert.equal(accepted.status(), 200, engine.name() + " local chat admission");
      assert.deepEqual(submissions.at(-1), {origin, question:"检查局域网首问"});
      await page.getByText(answer, {exact:true}).waitFor();

      const rejected = await submit("检查入口拒绝提示");
      assert.equal(rejected.status(), 403);
      await page.getByText("工作台入口拒绝了本轮请求（HTTP 403）。", {exact:true}).waitFor();
      console.log(engine.name() + " accepted LAN chat and displayed an HTTP 403 rejection");
    } finally {
      await browser.close();
    }
  }
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
