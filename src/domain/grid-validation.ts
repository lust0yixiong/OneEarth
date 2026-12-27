import {isValidCell,getResolution} from "h3-js";
import {validWindow} from "./time-window";

export function pair(v: unknown): v is [number, number] {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    v.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}
export function coordinate(v: unknown) {
  return pair(v) && v[0] >= -180 && v[0] <= 180 && v[1] >= -90 && v[1] <= 90;
}
function grid(v: any) {
  return (
    v &&
    typeof v.label === "string" &&
    typeof v.key === "string" &&
    ((v.system === "h3" && Number.isInteger(v.n) && v.n >= 2 && v.n <= 7) ||
      (v.system === "s2" && [5, 6, 8, 9, 11, 12].includes(v.n)))
  );
}
export function validSelection(s: any) {
  if (s !== null) {
    if (!s || !coordinate(s.point) || !grid(s.grid) || typeof s.id !== "string")
      return false;
    if (
      s.grid.system === "h3" &&
      (!isValidCell(s.id) || getResolution(s.id) !== s.grid.n)
    )
      return false;
    if (s.grid.system === "s2") {
      if (!/^[0-9]{1,20}$/.test(s.id)) return false;
      const id = BigInt(s.id),
        levelBit = 1n << BigInt(2 * (30 - s.grid.n));
      if (id <= 0n || id >> 61n > 5n || (id & -id) !== levelBit) return false;
    }
  }
  return true;
}

export function validGridFilters(f:any,needCount:number){
  if (
    !f ||
    !Number.isInteger(f.need) ||
    f.need < -1 ||
    f.need >= Math.max(1, needCount) ||
    !["type", "source", "place"].every(
      (k) => typeof f[k] === "string" && f[k].length <= 100,
    )
  )
    return false;
  if (
    (f.utcWindow != null && !validWindow(f.utcWindow)) ||
    ![f.period, f.depth].every((r) => r === null || (pair(r) && r[0] <= r[1]))
  )
    return false;
  if (!(
    f.maxDem === null ||
    (typeof f.maxDem === "number" && Number.isFinite(f.maxDem) && f.maxDem > 0)
  ))
    return false;
  return true;
}
