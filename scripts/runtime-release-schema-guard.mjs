import {readFile} from "node:fs/promises";
import path from "node:path";

export async function runtimeOperationRunKey(database) {
  const {rows: [row]} = await database.query(`
    SELECT relation IS NOT NULL AS present, ARRAY(
      SELECT a.attname::text
      FROM pg_constraint AS c
      CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, position)
      JOIN pg_attribute AS a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
      WHERE c.conrelid = relation AND c.contype = 'p'
      ORDER BY k.position
    ) AS columns
    FROM (SELECT to_regclass('runtime_operation_runs') AS relation) AS schema_state`);
  if (!row.present) return "absent";
  if (row.columns.join(",") === "run_id") return "single";
  if (row.columns.join(",") === "run_id,operation_id") return "composite";
  throw new Error("无法确认运行操作关联表的主键，已停止启动切换。");
}

export async function requireRuntimeReleaseCompatibility(database, releaseDirectory) {
  if (await runtimeOperationRunKey(database) !== "composite") return;
  let compatibility;
  try {
    compatibility = JSON.parse(await readFile(path.join(releaseDirectory, "server/runtime-operation-run-key.json"), "utf8"));
  } catch (error) {
    if (error?.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
  }
  const key = compatibility?.writeKey;
  if (!Array.isArray(key) || key.length !== 2 || key[0] !== "run_id" || key[1] !== "operation_id") {
    throw new Error("运行时库已使用复合操作主键。请使用声明支持该主键的发布版本保留和续接原任务。");
  }
}
