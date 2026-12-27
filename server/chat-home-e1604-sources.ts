import type { ChatHomeE1604CatalogueHeaderSource } from "./chat-home-e1604-wiring";
import type { ProjectionQuery } from "./spatial-paper-sync";

const headKeys = ["operation", "generation", "revision", "publishedCount", "versionCount"] as const;

/**
 * Adapts the existing read-only paper projection head query
 * (server/spatial-paper-sync.ts discoveryPaperProjection -> existing discovery
 * /message:send oneearth.paper.projection.query.v1 {operation:"head"}) into the
 * e1604 catalogue head source. It performs no DB write, migration, caching or
 * background refresh; each call is one on-demand read-only head request.
 */
export function chatHomeE1604CatalogueHeaderSourceFromProjection(
  query: ProjectionQuery,
): ChatHomeE1604CatalogueHeaderSource {
  return {
    async current(signal?: AbortSignal): Promise<unknown> {
      const requestSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
        : AbortSignal.timeout(12000);
      const raw = await query({ operation: "head" }, requestSignal);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("catalogue_head_invalid");
      const head = raw as Record<string, unknown>;
      if (Object.keys(head).some(key => !(headKeys as readonly string[]).includes(key)))
        throw new Error("catalogue_head_keys_invalid");
      if (head.operation !== "head") throw new Error("catalogue_head_operation_invalid");
      if (typeof head.generation !== "string" || head.generation.length === 0 ||
          typeof head.revision !== "string" || head.revision.length === 0)
        throw new Error("catalogue_head_identity_invalid");
      const hasPublishedCount = head.publishedCount !== undefined;
      const hasVersionCount = head.versionCount !== undefined;
      if (hasPublishedCount && (typeof head.publishedCount !== "number" ||
          !Number.isSafeInteger(head.publishedCount) || head.publishedCount < 0))
        throw new Error("catalogue_head_counts_invalid");
      if (hasVersionCount && (typeof head.versionCount !== "number" ||
          !Number.isSafeInteger(head.versionCount) || head.versionCount < 0))
        throw new Error("catalogue_head_counts_invalid");
      if (hasPublishedCount && hasVersionCount &&
          (head.publishedCount as number) > (head.versionCount as number))
        throw new Error("catalogue_head_counts_invalid");
      return {
        operation: "head",
        generation: head.generation,
        revision: head.revision,
        ...(hasPublishedCount ? { publishedCount: head.publishedCount } : {}),
        ...(hasVersionCount ? { versionCount: head.versionCount } : {}),
      };
    },
  };
}
