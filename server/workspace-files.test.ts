import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { workspaceFiles } from "./workspace-files";
import { workspaceHeader } from "../src/domain/account-session";
import { defaultHomeQuestions } from "../src/domain/chat-home";
import { modelProfileAccessHeader, type ModelProfileDraft } from "../src/domain/user-model-profile";
import { modelProfileOwner, userModelProfiles } from "./user-model-profiles";
import { userModelProfileRoutes } from "./user-model-profile-routes";

test("workspace files, in-memory preview and model revisions require the original owner", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "oe-workspace-files-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  await writeFile(path.join(root, "chat-home.json"), JSON.stringify({questions:["legacy"]}));
  const previous = process.env.ONEEARTH_ACCOUNTS_ENABLED;
  t.after(() => {
    if (previous === undefined) delete process.env.ONEEARTH_ACCOUNTS_ENABLED;
    else process.env.ONEEARTH_ACCOUNTS_ENABLED = previous;
  });
  process.env.ONEEARTH_ACCOUNTS_ENABLED = "0";
  const legacy = userModelProfiles(root);
  const profile:ModelProfileDraft = {label:"fixture",baseUrl:"https://models.example/v1",modelId:"fixture",
    protocol:"responses",apiKey:"synthetic-only"};
  const unowned = legacy.save(profile,"c".repeat(64),false);
  process.env.ONEEARTH_ACCOUNTS_ENABLED = "1";
  const app = express();
  app.use(express.json());
  for (const id of ["a", "b"]) app.use("/"+id, (_req, res, next) => {
    res.locals.accountPrincipal = {accountId:id, workspaceId:"workspace-"+id};
    next();
  });
  let reads = 0;
  const files = workspaceFiles(root, true, {request: async url => ({
    url:url.href, status:200, headers:{"content-type":"application/pdf",etag:'"v1"'},
    bytes:Buffer.from("%PDF-1.7\nfixture-"+(++reads)), truncated:false
  })});
  const models = userModelProfiles(root);
  const routes = express.Router();
  routes.use(files);
  routes.use("/profile",userModelProfileRoutes(models, []));
  routes.get("/authorized/:id",(req,res) => { res.json(models.authorize(req.params.id,modelProfileOwner(req,res))); });
  app.use(["/a","/b","/none"],routes);
  const server = app.listen(0,"127.0.0.1");
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server,"listening");
  const origin = "http://127.0.0.1:"+(server.address() as {port:number}).port;
  const request = (id:string, route:string, body?:unknown, method="POST", owner="c") =>
    fetch(origin+"/"+id+route, {method:body===undefined?"GET":method,
      headers:{"content-type":"application/json",[workspaceHeader]:"workspace-a",[modelProfileAccessHeader]:owner.repeat(64)},
      body:JSON.stringify(body)});
  const home = "/api/settings/chat-home", preview = "/api/source-preview";
  assert.equal((await request("none",home)).status,401);
  const initial = await (await request("a",home)).json();
  assert.deepEqual(initial.questions,defaultHomeQuestions);
  assert.equal((await request("a",home,{...initial,questions:["only a"]},"PUT")).status,200);
  assert.deepEqual(await (await request("b",home)).json(),initial);
  assert.deepEqual((await (await request("a",home)).json()).questions,["only a"]);

  const source = {url:"https://example.org/fixture.pdf"};
  const pdf = await (await request("a",preview,source)).json();
  assert.equal(pdf.kind,"pdf");
  assert.equal((await request("b",pdf.fileUrl)).status,410);
  assert.equal((await request("none",pdf.fileUrl)).status,401);
  const second = await (await request("b",preview,source)).json();
  assert.notEqual(second.fileUrl,pdf.fileUrl);
  assert.equal((await (await request("a",preview,source)).json()).fileUrl,pdf.fileUrl);
  assert.equal(reads,2);
  const first = await request("a",pdf.fileUrl);
  assert.match(first.headers.get("cache-control")??"",/no-store/);
  assert.match(await first.text(),/fixture-1/);

  assert.equal(models.get(unowned.id,profile.modelId),undefined);
  const save = (id:string,previousId?:string) => request(id,"/profile/save",{profile:{...profile,previousId},executor:"oneearth"});
  assert.equal((await save("a",unowned.id)).status,404);
  assert.equal(legacy.authorize(unowned.id,"c".repeat(64)),true);
  const saved = await save("a");
  assert.equal(saved.status,200);
  const {profile:{id}} = await saved.json();
  assert.equal(legacy.get(id,profile.modelId),undefined);
  assert.equal((await save("b",id)).status,404);
  assert.equal((await save("a",id)).status,200);
  const check = "/authorized/"+id;
  assert.equal(await (await request("a",check)).json(),true);
  assert.equal(await (await request("b",check)).json(),false);
  assert.equal(await (await request("none",check)).json(),false);
  assert.equal(await (await request("a",check,undefined,"GET","d")).json(),false);
});
