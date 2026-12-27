// This is a fail-closed configuration boundary, not proof of a bucket ACL.
export function restrictedImerg(env = process.env) {
  return env.ONEEARTH_IMERG_DISPLAY_SHA256 !== undefined || env.ONEEARTH_IMERG_SEAL_SHA256 !== undefined ||
    /^\/*v21-159(?:\/|$)/.test((env.ONEEARTH_OBJECT_PREFIX ?? "").trim());
}

export function requireImergPins(env = process.env) {
  const inventory = env.ONEEARTH_IMERG_DISPLAY_SHA256, seal = env.ONEEARTH_IMERG_SEAL_SHA256;
  const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  if (!digest(inventory) || !digest(seal) || inventory === seal ||
      !["v21-159/imerg/" + inventory, "v21-159/imerg/" + inventory + "/"].includes(env.ONEEARTH_OBJECT_PREFIX))
    throw Error("受限展示缺少独立且一致的库存与封存绑定。");
}

export function rejectLegacyImerg(env = process.env) {
  if (restrictedImerg(env)) throw Error("受限展示禁止旧发布、导入或转储。");
}

export function removeImergAccess(env) {
  for (const name of Object.keys(env))
    if (/^(?:AWS_|ONEEARTH_(?:OBJECT_|IMERG_|S3_))/.test(name)) delete env[name];
  // Disabling metadata resolution grants no bucket access. Keep it enforced
  // even if a caller omitted it or passed a conflicting value.
  env.AWS_EC2_METADATA_DISABLED = "true";
}
