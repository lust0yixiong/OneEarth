import path from "node:path";
import { Router, type RequestHandler, type Response } from "express";
import { workspaceKey, workspacePrincipal } from "./workspace-key";
import { chatHomeSettings, type ChatHomePublicQuestionReferences } from "./chat-home";
import { chatHomeQuestions } from "./chat-home-questions";
import {
  chatHomePublicationStore,
  type ChatHomeAuthorizationScope,
  type ChatHomePublishedItem,
  type ChatHomePublisherAuthority,
} from "./chat-home-publication";
import type { ChatHomeCallerAuthority, ChatHomeDiscoveryClient, ChatHomeSpatialCounter } from "./chat-home-materials";
import { sourcePreview } from "./source-preview";

export interface ChatHomeWorkspaceProviders {
  /** Server-injected real authority; omitted by default means publication is unavailable. */
  publisherAuthority?: ChatHomePublisherAuthority;
  /** Server-injected verified runtime discovery boundary; omitted by default. */
  discovery?: ChatHomeDiscoveryClient;
  /** Server-injected caller authorization from existing trusted server state; omitted by default. */
  callerAuthority?: ChatHomeCallerAuthority;
  /** Per-request account-session guard derived from accountAccess; omitted in legacy fixtures. */
  sessionGuard?: RequestHandler;
  /** Server-injected in-process trusted spatial assembly; omitted by default. */
  spatial?: ChatHomeSpatialCounter;
  /** Explicit single-approved-question guard for reference-only unknown-revision items. */
  questionReferencePolicy?: (item: ChatHomePublishedItem) => boolean;
  /** Explicit deployment-enabled public controlled-question cards provider; only applied with accounts disabled. */
  publicQuestionReferences?: ChatHomePublicQuestionReferences;
}

export function workspaceFiles(state: string, enabled = process.env.ONEEARTH_ACCOUNTS_ENABLED === "1",
  options?: Parameters<typeof sourcePreview>[1], chatHomeProviders: ChatHomeWorkspaceProviders = {}) {
  const router = Router();
  const scopeFor = (res: Response): ChatHomeAuthorizationScope | undefined => {
    if (!enabled) return {accountId:null, workspaceId:null};
    const principal = workspacePrincipal(res);
    return principal ? {accountId:principal.accountId, workspaceId:principal.workspaceId} : undefined;
  };
  const publicationFor = (directory: string) =>
    chatHomePublicationStore(path.join(directory, "chat-home-publication.json"), chatHomeProviders.publisherAuthority,
      chatHomeProviders.questionReferencePolicy ? {referencePolicy: chatHomeProviders.questionReferencePolicy} : {});
  if (chatHomeProviders.sessionGuard) {
    // The new single-question route is never an anonymous entry: it stays guarded
    // even when accounts are disabled, and the guard fails closed without account store.
    router.use("/api/chat-home/questions", chatHomeProviders.sessionGuard);
    if (enabled) router.use("/api/settings/chat-home", chatHomeProviders.sessionGuard);
  }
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
  mount("/api/settings/chat-home", dir => chatHomeSettings(path.join(dir, "chat-home.json"), {
    publication: publicationFor(dir),
    scope: scopeFor,
    ...(!enabled && chatHomeProviders.publicQuestionReferences
      ? { publicQuestionReferences: chatHomeProviders.publicQuestionReferences } : {}),
  }));
  mount("/api/chat-home/questions", dir => chatHomeQuestions({
    publication: publicationFor(dir),
    scope: scopeFor,
    discovery: chatHomeProviders.discovery,
    callerAuthority: chatHomeProviders.callerAuthority,
    spatial: chatHomeProviders.spatial,
  }));
  mount("/api/source-preview", dir => sourcePreview(path.join(dir, "source-preview"), options));
  return router;
}
