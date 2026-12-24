import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { decodeGTFS } from "../lib/gtfs";
import { commute } from "../lib/commute";
import { midnight, type Feed } from "../lib/realtime";

// X, Y, then the two commute stops, 1.1 km apart on a straight road.
const calls = (trip: string, stops: string[], start: number) =>
  stops.map((s, i) => {
    const t = `${10 + Math.floor((start + i * 2) / 60)}:${String((start + i * 2) % 60).padStart(2, "0")}:00`;
    return `${trip},${t},${t},${s},${i + 1}`;
  });
const out = ["X", "Y", "RE310124", "RE310240"];
const files = {
  "routes.txt":
    "route_id,route_type,route_short_name,route_long_name\nRE02,3,02,Due\nRE09,3,09,Nove",
  "stops.txt":
    "stop_id,stop_name,stop_lat,stop_lon\nX,VIA X,44.70,10.60\nY,VIA Y,44.71,10.60\nRE310124,STAZIONE FS,44.72,10.60\nRE310240,LATTERIE RIUNITE,44.73,10.60",
  "trips.txt":
    "route_id,service_id,trip_id,trip_headsign,shape_id\nRE02,s,A,LATTERIE,x\nRE02,s,SHORT,STAZIONE FS,x\nRE09,s,OTHER,LATTERIE,x\nRE02,s,BACK,STAZIONE FS,x",
  "stop_times.txt": [
    "trip_id,arrival_time,departure_time,stop_id,stop_sequence",
    ...calls("A", out, 0),
    ...calls("SHORT", out.slice(0, 3), 10),
    ...calls("OTHER", out, 1),
    ...calls("BACK", ["RE310240", "RE310124"], 20),
  ].join("\n"),
  "calendar_dates.txt": "service_id,date,exception_type\ns,20261216,1",
  "shapes.txt":
    "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nx,44.70,10.60,1\nx,44.73,10.60,2",
};
const db = decodeGTFS(
  zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])),
  ),
);
const now = midnight("20261216") + 10 * 3600 + 60;
const vehicle = (latitude: number, stop_id: string, trip?: string): Feed => ({
  header: { timestamp: now },
  entity: [
    {
      id: "v",
      vehicle: {
        trip: {
          trip_id: trip || "",
          start_date: trip ? "20261216" : "",
          route_id: "RE02",
        },
        position: { latitude, longitude: 10.6 },
        timestamp: now,
        stop_id,
        current_stop_sequence: trip ? 2 : 0,
        vehicle: { id: "v" },
      },
    },
  ],
});
test("commute keeps the chosen lines and only runs that reach the other stop", () => {
  const work = commute(db, undefined, undefined, "work", now);
  assert.deepEqual(
    work.map((r) => r.trip),
    ["A"],
  );
  assert.equal(work[0].until - work[0].time, 120);
  assert.equal(work[0].left, undefined);
  // A run that ends at the other stop counts too.
  assert.deepEqual(
    commute(db, undefined, undefined, "home", now).map((r) => r.trip),
    ["BACK"],
  );
});
test("a bus is placed by its trip, or by where it is between two stops", () => {
  const exact = commute(
    db,
    vehicle(44.705, "Y", "A"),
    undefined,
    "work",
    now,
  )[0];
  assert.equal(exact.left, 2);
  assert.equal(exact.next, "Via Y");
  const guess = commute(db, vehicle(44.705, "Y"), undefined, "work", now)[0];
  assert.equal(guess.left, 2);
  // Beyond its next stop: it is coming back, away from the boarding stop.
  const away = commute(db, vehicle(44.715, "Y"), undefined, "work", now)[0];
  assert.equal(away.left, undefined);
});
