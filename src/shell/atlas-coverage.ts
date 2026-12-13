import { createCoverageClient } from "../globe/coverage-client";
import { emptyFilters, gridSpec } from "../domain/spatial";
import { countBands } from "../domain/distribution-heat";

// R2 is small enough to use the same paged coverage client as the workbench.
// Keep the samples used to draw study links out of the spatial counts.
const grid = gridSpec("h3", 2);
export const atlasPalette = countBands.map((band) => band.color);
export function atlasBand(count: number | undefined) {
  if (!count || !Number.isSafeInteger(count) || count < 1) return -1;
  for (let i = countBands.length - 1; i >= 0; --i) if (count >= countBands[i].min) return i;
  return -1;
}

type AtlasCoverage = {
  values: ReadonlyMap<string, number>;
  revision?: string;
  error: string;
  notice: string;
};

export function observeAtlasCoverage(
  ids: string[],
  update: (next: AtlasCoverage) => void,
  fetcher: typeof fetch = fetch,
) {
  const filters = emptyFilters();
  let hint = 0,
    disposed = false,
    visible = false;
  const client = createCoverageClient(() => queueMicrotask(read), fetcher);
  function read() {
    if (disposed) return;
    const frame = client.read(grid, ids, filters, null, hint, !visible);
    if (!visible) return;
    const values = new Map<string, number>();
    // Only a cell explicitly returned as ready can mean zero.
    if (frame.revision && !frame.error) {
      for (const id of frame.ready) {
        const count = frame.cells.get(id) ?? 0;
        if (Number.isSafeInteger(count) && count >= 0) values.set(id, count);
      }
    }
    update({ values, revision: frame.revision, error: frame.error, notice: frame.notice });
  }
  return {
    setVisible(next: boolean) {
      if (visible === next) return;
      visible = next;
      if (visible) hint++;
      read();
    },
    verify() {
      if (visible) {
        hint++;
        read();
      }
    },
    dispose() {
      disposed = true;
      client.dispose();
    },
  };
}
