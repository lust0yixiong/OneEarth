import path from "node:path";

export function adminBoundaryDirectory(state: string, override = process.env.ONEEARTH_ADMIN_BOUNDARY_DIR) {
  return override || path.join(state, "admin-boundaries");
}
