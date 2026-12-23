import test from "node:test";
import assert from "node:assert/strict";
import { editClips, exportRanges, lengthOf, sourceAt } from "./clips.mjs";

test("successive edits use the joined clock without modifying earlier edits", () => {
  const original = [[0, 12]];
  const first = editClips(original, [2, 4], "cut");
  const second = editClips(first, [5, 7], "cut");
  assert.deepEqual(exportRanges(second), {
    start: 0,
    end: 12,
    cuts: [
      [2, 4],
      [7, 9],
    ],
  });
  const trimmed = editClips(second, [1, 7], "trim");
  assert.deepEqual(trimmed, [
    [1, 2],
    [4, 7],
    [9, 11],
  ]);
  assert.equal(lengthOf(trimmed), 6);
  assert.equal(sourceAt(trimmed, 1), 4);
  assert.equal(sourceAt(trimmed, 4), 9);
  assert.equal(sourceAt(trimmed, 6), 11);
  assert.deepEqual(editClips(trimmed, [0.5, 5], "cut"), [
    [1, 1.5],
    [10, 11],
  ]);
  assert.deepEqual(first, [
    [0, 2],
    [4, 12],
  ]);
  assert.deepEqual(original, [[0, 12]]);
});

test("cuts at either end become trim boundaries", () => {
  const first = editClips([[0, 10]], [0, 1.25], "cut");
  const last = editClips(first, [6, 8.75], "cut");
  assert.deepEqual(exportRanges(last), { start: 1.25, end: 7.25, cuts: [] });
});
