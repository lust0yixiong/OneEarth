import test from "node:test";
import assert from "node:assert/strict";
import { collectIntensityFrame, frameIntensityColor, intensityBand, intensityColor, mapFrameKey, validIntensitySlot } from "./intensity";

test("V2.1 R2 intensity retains the six design stops, logarithmic scale and verified zero", () => {
  assert.equal(intensityBand(undefined), undefined);
  assert.equal(intensityBand(0), -1);
  assert.equal(intensityBand(-1), undefined);
  assert.equal(intensityBand(0.42), 10);
  assert.equal(intensityBand(100), 71);
  assert.equal(intensityColor(undefined), undefined);
  assert.equal(intensityColor(-1), undefined);
  assert.deepEqual([0, 7, 22, 40, 56, 71].map(intensityColor), ["rgb(163,210,219)", "rgb(142,207,197)",
    "rgb(74,179,145)", "rgb(24,143,126)", "rgb(16,106,113)", "rgb(16,77,103)"]);
});

test("only a complete current viewport maps verified intensity to paint; a zero paints nothing", async () => {
  const cells = Array.from({ length: 513 }, (_, index) => `cell-${index}`);
  const sizes: number[] = [];
  const frame = await collectIntensityFrame(cells, AbortSignal.timeout(1000), async batch => {
    sizes.push(batch.length);
    return new Map(batch.map(cell => [cell, cell === cells[0] ? { value: 0, band: -1 } : { value: .42, band: 10 }]));
  });
  assert.deepEqual(sizes, [512, 1]);
  assert.ok(frame);
  const reading = { viewportKey: mapFrameKey("h2", cells), bands: frame };
  assert.equal(frameIntensityColor(reading, mapFrameKey("h2", [...cells].reverse()), cells[1]), "rgb(128,201,187)");
  assert.equal(frameIntensityColor(reading, reading.viewportKey, cells[0]), undefined);
  assert.equal(frameIntensityColor(reading, mapFrameKey("h2", cells.slice(1)), cells[1]), undefined);
  assert.equal(frameIntensityColor(undefined, reading.viewportKey, cells[1]), undefined);
  const absentBatch = await collectIntensityFrame(cells, AbortSignal.timeout(1000), async batch => batch.length === 1
    ? undefined : new Map(batch.map(cell => [cell, { value: .42, band: 10 }])));
  assert.equal(absentBatch, undefined);
  const controller = new AbortController();
  await assert.rejects(collectIntensityFrame(cells, controller.signal, async batch => {
    if (batch.length === 1) controller.abort();
    return new Map(batch.map(cell => [cell, { value: .42, band: 10 }]));
  }), { name: "AbortError" });
});

test("valid intensity controls distinguish the annual, cumulative and full-period slot boundaries", () => {
  for (const year of [2000, 2025, 2026]) {
    assert.equal(validIntensitySlot({ year, singleYear: true }), true);
    assert.equal(validIntensitySlot({ year, singleYear: false }), true);
  }
  for (const year of [1999, 2027, 2025.5, NaN]) assert.equal(validIntensitySlot({ year, singleYear: false }), false);
});
