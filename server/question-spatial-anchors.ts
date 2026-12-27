import type { PaperRecord } from "../src/domain/paper-record";

export type QuestionSpatialAnchorKind = "point" | "coverage";

export interface QuestionSpatialAnchor {
  point: [number, number];
  kind: QuestionSpatialAnchorKind;
  group: number;
}

export interface QuestionAnchorHead {
  generation: string;
  revision: string;
}

export interface QuestionAnchorMember {
  dsKey: string;
  id: string;
}

export interface QuestionAnchorQuestion {
  questionKey: string;
  members: readonly QuestionAnchorMember[];
}

export interface QuestionAnchorRequest {
  head: QuestionAnchorHead;
  questions: readonly QuestionAnchorQuestion[];
}

export interface QuestionAnchorQuestionResponse {
  questionKey: string;
  anchors: QuestionSpatialAnchor[];
}

export interface QuestionAnchorResponse {
  head: QuestionAnchorHead;
  questions: QuestionAnchorQuestionResponse[];
}

export interface QuestionAnchorPublishedEntry {
  id: string;
  dsKey: string;
  points: readonly unknown[];
  profile?: unknown;
  published?: boolean;
}

export const GDR284_DS_KEY = "doi:10.15121/1148779";

export type QuestionSpatialAnchorRecord = Pick<PaperRecord, "dsKey" | "id"> & {
  points: readonly unknown[];
  need?: Pick<PaperRecord["need"], "profile"> | null;
  profile?: unknown;
};
type InputRecord = QuestionSpatialAnchorRecord;
type Vector = [number, number, number];

interface Candidate {
  point: [number, number];
  vector: Vector;
  order: number;
}

interface Material {
  dsKey: string;
  order: number;
  points: Candidate[];
  blocked: boolean;
}

const MAX_ANCHORS = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Quarantine the disputed GDR 284 east-longitude coordinate before selection. */
export function questionMapMember<T extends { dsKey: string; points: readonly unknown[] }>(member: T): T {
  if (member.dsKey !== GDR284_DS_KEY) return member;
  const points = Array.isArray(member.points) ? member.points.filter(point => !(
    Array.isArray(point) && point.length === 2 && point[0] === 115 && point[1] === 43
  )) : member.points;
  return { ...member, points } as T;
}

function validCoordinate(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [lon, lat] = value;
  return typeof lon === "number" && typeof lat === "number" &&
    Number.isFinite(lon) && Number.isFinite(lat) &&
    lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90;
}

function positionKey([lon, lat]: readonly [number, number]): string {
  const normalizedLat = Object.is(lat, -0) ? 0 : lat;
  const normalizedLon = Math.abs(normalizedLat) === 90 ? 0 : lon === 180 ? -180 : Object.is(lon, -0) ? 0 : lon;
  return normalizedLon + "," + normalizedLat;
}

function unitVector([lon, lat]: readonly [number, number]): Vector {
  const lonRad = lon * Math.PI / 180;
  const latRad = lat * Math.PI / 180;
  const cosLat = Math.cos(latRad);
  return [cosLat * Math.cos(lonRad), cosLat * Math.sin(lonRad), Math.sin(latRad)];
}

/** Chord squared on the unit sphere: handles the antimeridian and high-latitude convergence. */
function separation(a: Vector, b: Vector): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

/** Product normalizePaperSpace marks boxes with longitude span >= 180 as broad. */
function profileAreaBroad(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  const bbox = raw.bbox;
  if (Array.isArray(bbox) && bbox.length === 4 &&
      bbox.every(value => typeof value === "number" && Number.isFinite(value)) &&
      (bbox[2] as number) - (bbox[0] as number) >= 180) return true;
  if (!Array.isArray(raw.coordinates)) return false;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let count = 0;
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      if (Number.isFinite(value[0])) {
        minLon = Math.min(minLon, value[0]);
        maxLon = Math.max(maxLon, value[0]);
        count++;
      }
      return;
    }
    for (const item of value) visit(item);
  };
  visit(raw.coordinates);
  return count > 0 && maxLon - minLon >= 180;
}

/**
 * Exclude explicit non-spatial/restricted/world/broad/regional-approximate
 * materials before reading any official point. Product-shaped profiles that
 * merely carry a bounded bbox or a point list remain eligible.
 */
function excludedSpatialProfile(profile: Record<string, unknown> | null): boolean {
  if (profile === null) return false;
  if (profile.spatial === "nonspatial" || profile.spatial === "restricted") return true;
  if (profile.extent === "world") return true;
  if (typeof profile.coverage === "string" &&
      /行政范围近似|海纳登记国家|图集边界近似|区域近似|宽泛|官方元数据标注全球范围|数据集元数据标注全球范围|全球范围|^全球|^世界|\bglobal\b|world\s*wide/i.test(profile.coverage)) {
    return true;
  }
  return profileAreaBroad(profile.area);
}

/**
 * Deterministic synchronous selection of at most eight official-point
 * anchors for one question's already-joined, same-generation published
 * records. Only valid finite lon/lat entries from record.points are emitted
 * (kind "point"); "coverage" stays in the type for compatibility but is never
 * derived here. Selection reserves single-position materials first so shared
 * coordinates do not starve them in favour of multi-point materials, prefers
 * spatial dispersion across the antimeridian/high latitudes, and assigns
 * contiguous groups 0..7 to the dsKeys actually selected, without emitting IDs.
 */
export function questionSpatialAnchors(records: readonly InputRecord[]): QuestionSpatialAnchor[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  const materials = new Map<string, Material>();
  let materialOrder = 0;

  for (const record of records) {
    if (!isRecord(record)) continue;
    const member = questionMapMember(record as InputRecord);
    const dsKey = member.dsKey;
    if (typeof dsKey !== "string" || dsKey.trim().length === 0) continue;
    let material = materials.get(dsKey);
    if (!material) {
      material = { dsKey, order: materialOrder++, points: [], blocked: false };
      materials.set(dsKey, material);
    }
    const need = member.need;
    const profile = isRecord(need) && isRecord(need.profile) ? need.profile
      : isRecord(member.profile) ? member.profile : null;
    if (excludedSpatialProfile(profile)) {
      material.blocked = true;
      continue;
    }
    if (material.blocked || !Array.isArray(member.points)) continue;
    const seen = new Set(material.points.map(candidate => positionKey(candidate.point)));
    for (const rawPoint of member.points) {
      if (!validCoordinate(rawPoint)) continue;
      const point: [number, number] = [rawPoint[0], rawPoint[1]];
      const key = positionKey(point);
      if (seen.has(key)) continue;
      seen.add(key);
      material.points.push({ point, vector: unitVector(point), order: material.points.length });
    }
  }

  const eligible = [...materials.values()].filter(material => !material.blocked && material.points.length > 0);
  if (eligible.length === 0) return [];
  const positionUsers = new Map<string, number>();
  for (const material of eligible) {
    for (const candidate of material.points) {
      const key = positionKey(candidate.point);
      positionUsers.set(key, (positionUsers.get(key) ?? 0) + 1);
    }
  }

  const selected: { material: Material; candidate: Candidate; selectionOrder: number }[] = [];
  const selectedVectors: Vector[] = [];
  const usedPositions = new Set<string>();
  const selectedMaterials = new Set<Material>();
  const take = (material: Material, candidate: Candidate) => {
    selected.push({ material, candidate, selectionOrder: selected.length });
    selectedVectors.push(candidate.vector);
    usedPositions.add(positionKey(candidate.point));
    selectedMaterials.add(material);
  };
  const minDistance = (vector: Vector): number => {
    if (selectedVectors.length === 0) return 0;
    let score = Infinity;
    for (const other of selectedVectors) {
      const distance = separation(vector, other);
      if (distance < score) score = distance;
    }
    return Number.isFinite(score) ? score : 0;
  };
  const bestAvailable = (material: Material): Candidate | null => {
    let best: Candidate | null = null;
    let bestScore = -1;
    let bestUsers = Infinity;
    for (const candidate of material.points) {
      const key = positionKey(candidate.point);
      if (usedPositions.has(key)) continue;
      const score = minDistance(candidate.vector);
      const users = positionUsers.get(key) ?? 1;
      if (best === null || score > bestScore ||
          (score === bestScore && (users < bestUsers || (users === bestUsers && candidate.order < best.order)))) {
        best = candidate;
        bestScore = score;
        bestUsers = users;
      }
    }
    return best;
  };

  // Single-position materials reserve shared coordinates before multi-point
  // materials can choose an alternative position.
  const singleRemaining = new Set(eligible.filter(material => material.points.length === 1));
  while (selected.length < MAX_ANCHORS && singleRemaining.size > 0) {
    let bestMaterial: Material | null = null;
    let bestCandidate: Candidate | null = null;
    let bestScore = -1;
    for (const material of [...singleRemaining]) {
      const candidate = material.points[0];
      if (usedPositions.has(positionKey(candidate.point))) {
        singleRemaining.delete(material);
        continue;
      }
      const score = minDistance(candidate.vector);
      if (bestMaterial === null || score > bestScore ||
          (score === bestScore && material.order < bestMaterial.order)) {
        bestMaterial = material;
        bestCandidate = candidate;
        bestScore = score;
      }
    }
    if (!bestMaterial || !bestCandidate) break;
    take(bestMaterial, bestCandidate);
    singleRemaining.delete(bestMaterial);
  }

  // Give each remaining distinct material one node, choosing the least shared
  // and most spatially separated available official point.
  const multi = eligible.filter(material => material.points.length > 1)
    .sort((a, b) => a.points.length - b.points.length || a.order - b.order);
  for (const material of multi) {
    if (selected.length >= MAX_ANCHORS) break;
    if (selectedMaterials.has(material)) continue;
    const candidate = bestAvailable(material);
    if (candidate) take(material, candidate);
  }

  // Keep additional distinct official points of the already selected materials.
  while (selected.length < MAX_ANCHORS) {
    let bestMaterial: Material | null = null;
    let bestCandidate: Candidate | null = null;
    let bestScore = -1;
    for (const material of eligible) {
      if (!selectedMaterials.has(material)) continue;
      for (const candidate of material.points) {
        if (usedPositions.has(positionKey(candidate.point))) continue;
        const score = minDistance(candidate.vector);
        if (bestCandidate === null || score > bestScore ||
            (score === bestScore && (material.order < bestMaterial!.order ||
              (material.order === bestMaterial!.order && candidate.order < bestCandidate.order)))) {
          bestMaterial = material;
          bestCandidate = candidate;
          bestScore = score;
        }
      }
    }
    if (!bestMaterial || !bestCandidate) break;
    take(bestMaterial, bestCandidate);
  }

  if (selected.length === 0) return [];
  const groupMaterials = [...selectedMaterials].sort((a, b) => a.order - b.order);
  const groupByMaterial = new Map<Material, number>();
  groupMaterials.forEach((material, index) => groupByMaterial.set(material, index));
  const ordered = [...selected].sort((a, b) => {
    const groupA = groupByMaterial.get(a.material)!;
    const groupB = groupByMaterial.get(b.material)!;
    return groupA !== groupB ? groupA - groupB : a.selectionOrder - b.selectionOrder;
  });
  return ordered.map(({ material, candidate }) => ({
    point: [candidate.point[0], candidate.point[1]] as [number, number],
    kind: "point" as const,
    group: groupByMaterial.get(material)!,
  }));
}

/** Resolve one same-generation published snapshot for a whole batch, preserving request order. */
export function questionSpatialAnchorsForPublished(
  head: QuestionAnchorHead,
  published: ReadonlyMap<string, QuestionAnchorPublishedEntry>,
  questions: readonly QuestionAnchorQuestion[],
): QuestionAnchorResponse {
  return {
    head: { generation: head.generation, revision: head.revision },
    questions: questions.map(question => {
      const records: QuestionAnchorPublishedEntry[] = [];
      for (const member of question.members) {
        const entry = published.get(member.dsKey);
        if (!entry || entry.id !== member.id || entry.dsKey !== member.dsKey || entry.published !== true) {
          return { questionKey: question.questionKey, anchors: [] };
        }
        records.push(entry);
      }
      return { questionKey: question.questionKey, anchors: questionSpatialAnchors(records) };
    }),
  };
}
