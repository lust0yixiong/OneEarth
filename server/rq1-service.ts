import {createServer} from "node:http";
import {lstatSync} from "node:fs";
import {isAbsolute, join} from "node:path";
import {once} from "node:events";
import express from "express";
import {createAccountAccess} from "./account-routes";
import {createChatHomeE1604Wiring} from "./chat-home-e1604-wiring";
import {chatHomeE1604CatalogueHeaderSourceFromProjection} from "./chat-home-e1604-sources";
import {readEcsPrivatePaperListedMaterials, EcsPaperListedMaterialsReadError} from "./discovery-question-membership-ecs-listed";
import {inspectEcsPrivateSearchRecipesTarget} from "./discovery-question-membership-ecs-sdk";
import {discoveryPaperProjection} from "./spatial-paper-sync";
import {workspaceFiles} from "./workspace-files";

async function serve() {
  const directory = process.env.RUNTIME_DIRECTORY;
  if (!directory || !isAbsolute(directory)) throw Error("missing private runtime directory");
  const info = lstatSync(directory);
  if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0) {
    throw Error("unsafe runtime directory");
  }
  process.umask(0o077);
  const enabled = process.env.ONEEARTH_ACCOUNTS_ENABLED === "1";
  const account = await createAccountAccess({enabled});
  const catalogueHeaderSource = chatHomeE1604CatalogueHeaderSourceFromProjection(discoveryPaperProjection());
  const wiring = createChatHomeE1604Wiring(account, directory, {catalogueHeaderSource});
  const published = enabled && await wiring.ensureTrustedCardPublished();
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/health", async (_req, res) => {
    const target = inspectEcsPrivateSearchRecipesTarget();
    const catalogue = await catalogueHeaderSource.current().catch(() => null);
    const ready = target.state === "ready" && !!catalogue;
    res.status(ready ? 200 : 503).json({
      status: ready ? "ok" : "unavailable",
      release: process.env.ONEEARTH_RQ1_RELEASE,
      discovery: target.state,
      catalogueHead: !!catalogue,
      accountsEnabled: enabled,
      publishedAtStart: published,
    });
  });
  app.use((req, res, next) => {
    if (req.method !== "GET" || !/^\/api\/(settings\/chat-home|chat-home\/questions\/[^/]+\/materials)$/.test(req.path)) {
      res.sendStatus(404);
      return;
    }
    if (!enabled || !account.store) {
      res.sendStatus(401);
      return;
    }
    next();
  });
  app.use(account.privateApi, workspaceFiles(directory, enabled, undefined, wiring.providers));
  const server = createServer(app);
  server.listen(join(directory, "workbench.sock"));
  await once(server, "listening");
  const stop = () => {
    wiring.revoke();
    server.close(() => void account.close());
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

async function main() {
  const mode = process.argv[2];
  if (process.argv.length !== 3) throw Error("invalid arguments");
  if (mode === "serve") return serve();
  if (mode !== "read-listed") throw Error("unknown command");
  const result = await readEcsPrivatePaperListedMaterials();
  process.stdout.write(JSON.stringify(result) + "\n");
}

main().catch(error => {
  const code = error instanceof EcsPaperListedMaterialsReadError ? error.code : "rq1_service_unavailable";
  process.stderr.write(code + "\n");
  process.exitCode = 1;
});
