import path from "node:path";
import { Router } from "express";
import { workspaceKey } from "./workspace-key";
import { chatHomeSettings } from "./chat-home";
import { sourcePreview } from "./source-preview";

export function workspaceFiles(state: string, enabled = process.env.ONEEARTH_ACCOUNTS_ENABLED === "1",
  options?: Parameters<typeof sourcePreview>[1]) {
  const router = Router();
  function mount(route: string, create: (directory: string) => Router) {
    if (!enabled) { router.use(route, create(state)); return; }
    // Each preview router owns its pending requests, cache and PDF range readers.
    const recent = new Map<string, Router>();
    router.use(route, (req, res, next) => {
      const key = workspaceKey(res);
      if (!key) { res.sendStatus(401); return; }
      const files = recent.get(key) ?? create(path.join(state, "workspaces", key));
      recent.delete(key);
      recent.set(key, files);
      if (recent.size > 8) recent.delete(recent.keys().next().value!);
      files(req, res, next);
    });
  }
  mount("/api/settings/chat-home", dir => chatHomeSettings(path.join(dir, "chat-home.json")));
  mount("/api/source-preview", dir => sourcePreview(path.join(dir, "source-preview"), options));
  return router;
}
