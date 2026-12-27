import {Router,type Response} from "express";
import {
  validChatHomeQuestionKey,
  validChatHomeQuestionVersion,
  type ChatHomeAuthorizationScope,
  type ChatHomePublicationStore,
} from "./chat-home-publication";
import {
  ChatHomeMaterialsError,
  resolveChatHomeMaterials,
  type ChatHomeCallerAuthority,
  type ChatHomeDiscoveryClient,
  type ChatHomeSpatialCounter,
} from "./chat-home-materials";

export interface ChatHomeQuestionsOptions {
  publication: ChatHomePublicationStore;
  scope: (res: Response) => ChatHomeAuthorizationScope | undefined;
  discovery?: ChatHomeDiscoveryClient;
  callerAuthority?: ChatHomeCallerAuthority;
  spatial?: ChatHomeSpatialCounter;
}

export function chatHomeQuestions(options: ChatHomeQuestionsOptions) {
  const router = Router();
  router.get("/:questionKey/materials", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const scope = options.scope(res);
    if (!scope) {
      res.status(401).json({error: "需要有效的账号与工作区会话。"});
      return;
    }
    // The browser may submit only the stable key and the version it saw.
    const queryKeys = Object.keys(req.query);
    if (queryKeys.some(key => key !== "questionVersion")) {
      res.status(400).json({error: "同题资料查询只接受 questionVersion。"});
      return;
    }
    const requestedVersion = req.query.questionVersion;
    if (!validChatHomeQuestionVersion(requestedVersion)) {
      res.status(400).json({error: "需要当前题目的有效版次。"});
      return;
    }
    const questionKey = req.params.questionKey;
    if (!validChatHomeQuestionKey(questionKey)) {
      res.status(404).json({error: "题目不存在或当前不可见。"});
      return;
    }
    let listed;
    try {
      listed = await options.publication.list(scope, undefined, "chat-home.question.materials");
    } catch {
      res.status(503).json({error: "当前题目来源暂不可用。"});
      return;
    }
    if (listed.status === "unavailable") {
      res.status(503).json({error: "当前题目来源暂不可用。"});
      return;
    }
    const item = listed.items.find(candidate => candidate.questionKey === questionKey);
    if (!item) {
      res.status(404).json({error: "题目不存在或当前不可见。"});
      return;
    }
    if (item.questionVersion !== requestedVersion) {
      res.status(409).json({error: "题目版次已更新或失效，请重新读取首页问题。"});
      return;
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);
    try {
      if (!options.callerAuthority) {
        res.status(503).json({error: "当前调用方授权暂不可用。"});
        return;
      }
      let callerAllowed: boolean;
      try {
        callerAllowed = await options.callerAuthority.authorize({
          scope: {accountId: scope.accountId, workspaceId: scope.workspaceId},
          questionKey: item.questionKey,
          questionVersion: item.questionVersion,
          source: item.source,
          catalogue: item.catalogue,
          operation: "chat-home.question.materials",
          signal: controller.signal,
        }) === true;
      } catch {
        if (controller.signal.aborted && res.destroyed) return;
        res.status(503).json({error: "当前调用方授权暂不可用。"});
        return;
      }
      if (!callerAllowed) {
        res.status(403).json({error: "当前账号或工作区无权读取该题目资料。"});
        return;
      }
      if (!options.discovery) {
        res.status(503).json({error: "同题资料权威来源暂不可用。"});
        return;
      }
      const result = await resolveChatHomeMaterials({
        item,
        scope,
        discovery: options.discovery,
        spatial: options.spatial,
        signal: controller.signal,
      });
      if (res.destroyed) return;
      // Recheck current owner scope, session and revocation immediately before
      // returning readable names or verified members.
      let stillAllowed: boolean;
      try {
        stillAllowed = await options.callerAuthority.authorize({
          scope: {accountId: scope.accountId, workspaceId: scope.workspaceId},
          questionKey: item.questionKey,
          questionVersion: item.questionVersion,
          source: item.source,
          catalogue: item.catalogue,
          operation: "chat-home.question.materials",
          signal: controller.signal,
        }) === true;
      } catch {
        if (controller.signal.aborted && res.destroyed) return;
        res.status(503).json({error: "当前调用方授权暂不可用。"});
        return;
      }
      if (!stillAllowed) {
        res.status(403).json({error: "当前账号或工作区无权读取该题目资料。"});
        return;
      }
      res.json(result);
    } catch (error) {
      if (controller.signal.aborted && res.destroyed) return;
      if (error instanceof ChatHomeMaterialsError) {
        res.status(error.status).json({error: error.message});
      } else {
        res.status(503).json({error: "同题资料暂不可用。"});
      }
    } finally {
      res.off("close", abort);
    }
  });
  return router;
}
