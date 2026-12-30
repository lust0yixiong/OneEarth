import {adminBoundaryDirectory} from "./admin-boundary-directory";
import path from "node:path";
import {constellationService, parseSources} from "./constellations";
import {spatialRegions} from "./spatial-research-client";
import {spatialCoverageClient} from "./spatial-coverage-client";
import type {TaskStore} from "./task-store";
import type {RuntimeServices} from "./runtime-turn";
import {registerObservations} from "../src/domain/datasets";

export function runtimeServices(state: string, tasks: TaskStore, webTools?: RuntimeServices["webTools"]): RuntimeServices {
  const adminBoundaryDir = adminBoundaryDirectory(state);
  const push = constellationService(process.env.ONEEARTH_OBSERVATION_DB || path.join(state, "observations.sqlite"),
    parseSources(process.env.ONEEARTH_PUSH_SOURCES));
  registerObservations(push.latest().records, true);
  return {tasks, push, webTools, coverage: spatialCoverageClient(), researchRegionService: spatialRegions,
    adminBoundaryDir, canonicalCache: new Map()};
}
