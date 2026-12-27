import type {Coordinate} from "../domain/types";

export type DesktopPlace = {label: string; center: Coordinate};

// Geographical anchors already used by the atlas. Each is an approximate
// center for navigation, independent of the coverage returned by the index.
const places: readonly [string, RegExp, Coordinate][] = [
  ["杭州及周边", /杭州(?:市|及周边)?|\bhangzhou\b/iu, [120.16, 30.25]],
  ["上海", /上海(?:市)?|\bshanghai\b/iu, [121.47, 31.2]],
  ["青藏高原", /青藏高原|\bTibet\b/iu, [89.5, 32.7]],
  ["喜马拉雅", /喜马拉雅|\bhimalayas?\b/iu, [86, 29]],
  ["北海", /北海|\bnorth[ -]sea\b/iu, [3, 56]],
  ["长江流域", /长江(?:流域)?|\byangtze\b/iu, [109, 30]],
  ["中国", /中国|\bchina\b/iu, [105, 35]],
  ["日本", /日本|\bjapan\b/iu, [139, 37]],
  ["澳大利亚", /澳大利亚|澳洲|\baustralia\b/iu, [134, -25]],
  ["冰岛", /冰岛|\biceland\b/iu, [-18, 65]],
  ["格陵兰岛", /格陵兰(?:岛)?|\bgreenland\b/iu, [-40, 72]],
  ["尼泊尔", /尼泊尔|\bnepal\b/iu, [84, 28.5]],
  ["大西洋", /大西洋|\batlantic\b/iu, [-28, 11]],
  ["印度洋", /印度洋|\bindian ocean\b/iu, [76, -16]],
  ["西北太平洋", /西北太平洋|\bnorthwest pacific\b/iu, [145, 33]],
  ["太平洋", /太平洋|\bpacific\b/iu, [-165, 8]],
];

export function desktopPlace(query: string, exact = false): DesktopPlace | undefined {
  const text = query.trim();
  for (const [label, pattern, center] of places) {
    const found = text.match(pattern);
    if (found && (!exact || found[0] === text)) return {label, center};
  }
}
