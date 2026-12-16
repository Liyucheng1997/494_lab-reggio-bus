import { test } from "node:test";
import assert from "node:assert/strict";
import { trackFor, vehicleIndex, timelineRows } from "../lib/tracking";
import type { Bus, Detail, Point } from "../lib/types";

const points: Point[] = [
  [10.61, 44.7],
  [10.62, 44.7],
  [10.63, 44.7],
  [10.62, 44.7],
  [10.64, 44.7],
  [10.65, 44.7],
];
const detail: Detail = {
  line: "8",
  trip: "8-out",
  points,
  patterns: [],
  stops: ["before", "repeat", "loop", "repeat", "end", "after"].map(
    (id, i) => ({ id, seq: i + 10, platform: id, point: points[i] }),
  ),
};
test("saved segment respects the selected passage through a repeated stop", () => {
  const ride = {
    from: "repeat",
    seq: 13,
    end: "end",
    endSeq: 14,
    date: "20261216",
  };
  const track = trackFor(detail, ride)!;
  assert.equal(track.start, 3);
  assert.equal(track.end, 4);
  assert.deepEqual(track.path, points.slice(3, 5));
  assert.equal(trackFor(detail, { ...ride, seq: 99 }), undefined);
  assert.equal(trackFor(detail, { ...ride, end: "before" }), undefined);
  assert.equal(trackFor(detail)?.end, 5);
});
test("timeline does not guess among repeated stops or vehicles on another trip", () => {
  const bus: Bus = {
    id: "a",
    trip: detail.trip,
    date: "20261216",
    line: "8",
    point: points[2],
    bearing: 270,
    stopped: false,
    time: 1,
    next: "repeat",
    nextSeq: 13,
    to: "end",
    delay: null,
  };
  assert.equal(vehicleIndex(detail, bus), 3);
  assert.equal(vehicleIndex(detail, { ...bus, nextSeq: null }), -1);
  assert.equal(vehicleIndex(detail, { ...bus, trip: "return" }), -1);
  assert.equal(vehicleIndex(detail), -1);
});
test("summary includes the bus before boarding and both ends, full list keeps every stop", () => {
  const keys = [33, 43, 29];
  const rows = timelineRows(55, keys, true);
  for (const key of keys)
    assert.ok(rows.some((row) => row.index === key && !row.hidden));
  assert.ok(rows.some((row) => row.hidden > 1));
  assert.equal(timelineRows(55, keys, false).length, 55);
});
