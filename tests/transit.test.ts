import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { decodeGTFS, lineDetail, seconds } from "../lib/gtfs";
import {
  MARGIN,
  day,
  getLive,
  midnight,
  plan,
  runs,
  type Feed,
} from "../lib/realtime";
import { predicted } from "../lib/types";
import { patience } from "../lib/source";

const data = {
  "routes.txt":
    'route_id,route_type,route_short_name,route_long_name\nRE01,3,01,"Linea A, B"\nRE02,3,02,Linea BC',
  "stops.txt":
    "stop_id,stop_name,stop_lat,stop_lon\nA,STAZIONE FS,44.697,10.64\nA2,STAZIONE FS,44.6971,10.64\nB,VIA ROMA,44.70,10.65\nC,CENTRO,44.71,10.66",
  "trips.txt":
    "route_id,service_id,trip_id,trip_headsign,shape_id\nRE01,s,T1,VIA ROMA,x\nRE02,s,T2,CENTRO,y",
  "stop_times.txt":
    "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type\nT1,24:01:00,24:02:00,A2,1,0\nT1,24:12:00,24:12:00,B,2,1\nT2,24:17:00,24:17:00,B,1,0\nT2,24:40:00,24:40:00,C,2,1",
  "calendar_dates.txt":
    "service_id,date,exception_type\ns,20261215,1\ns,20261216,2",
  "shapes.txt":
    "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nx,44.7,10.65,2\nx,44.6971,10.64,1",
};
const db = decodeGTFS(
  zipSync(
    Object.fromEntries(Object.entries(data).map(([k, v]) => [k, strToU8(v)])),
  ),
);
const now = midnight("20261216");
const trip = { trip_id: "T1", start_date: "20261215", route_id: "RE01" };
function update(relation = "SCHEDULED"): Feed {
  return {
    header: { timestamp: now },
    entity: [
      {
        id: "trip",
        trip_update: {
          trip,
          stop_time_update: [
            {
              stop_id: "A2",
              stop_sequence: 1,
              departure: { time: now + 180, delay: 60 },
              schedule_relationship: relation,
            },
          ],
        },
      },
    ],
  };
}
test("Rome service dates and extended times", () => {
  assert.equal(seconds("25:03:01"), 90181);
  assert.equal(day(now - 1), "20261215");
  assert.equal(now, Date.parse("2026-12-15T23:00:00Z") / 1000);
  assert.equal(midnight("20260601"), Date.parse("2026-05-31T22:00:00Z") / 1000);
  assert.equal(runs(db, undefined, now).length, 2);
});
test("group platforms, keep stop ID and shape order", () => {
  assert.equal(db.network.stops.length, 3);
  assert.deepEqual(lineDetail(db, "RE01")?.points[0], [10.64, 44.6971]);
  const a = getLive(db, "A", undefined, update(), now).arrivals[0];
  assert.equal(a.platform, "A2");
  assert.equal(a.delay, 60);
  assert.equal(getLive(db, "C", undefined, undefined, now).arrivals.length, 0);
});
test("realtime boarding times are shown a minute early, never alighting or timetable times", () => {
  const a = getLive(db, "A", undefined, update(), now).arrivals[0];
  assert.equal(a.time, now + 180 - MARGIN);
  assert.equal(predicted(a), now + 180);
  // The bus stays listed until it is really due, then drops out.
  const later = update();
  later.header.timestamp = now + 150;
  assert.equal(
    getLive(db, "A", undefined, later, now + 190).arrivals.length,
    1,
  );
  assert.equal(
    getLive(db, "A", undefined, later, now + 201).arrivals.length,
    0,
  );
  const [leg] = plan(runs(db, update(), now), "A", "B", now)[0];
  assert.equal(leg.time, now + 180 - MARGIN);
  assert.equal(leg.until, now + 720);
  assert.equal(plan(runs(db, later, now + 170), "A", "B", now + 170).length, 1);
  const [timetable] = getLive(db, "A", undefined, undefined, now).arrivals;
  assert.equal(timetable.time, now + 120);
  assert.equal(predicted(timetable), now + 120);
});
test("stale predictions and NO_DATA use schedule", () => {
  const feed = update();
  feed.header.timestamp -= 181;
  for (const u of [feed, undefined, update("NO_DATA")]) {
    const [a] = getLive(db, "A", undefined, u, now).arrivals;
    assert.equal(a.time, now + 120);
    assert.equal(a.delay, null);
  }
});
test("canceled trips and skipped stops are not boardable", () => {
  const canceled = update();
  canceled.entity[0].trip_update!.trip.schedule_relationship = "CANCELED";
  for (const u of [canceled, update("SKIPPED")])
    assert.equal(getLive(db, "A", undefined, u, now).arrivals.length, 0);
  delete canceled.entity[0].trip_update!.trip.schedule_relationship;
});
test("GPS age comes from the observation, not publication time", () => {
  const gps: Feed = {
    header: { timestamp: now },
    entity: [
      {
        id: "v",
        vehicle: {
          trip,
          position: { latitude: 44.7, longitude: 10.7 },
          timestamp: now - 181,
          vehicle: { id: "bus" },
          current_stop_sequence: 2,
          stop_id: "B",
        },
      },
    ],
  };
  assert.equal(getLive(db, "A", gps, undefined, now).buses.length, 0);
  gps.entity[0].vehicle!.timestamp = now - 10;
  assert.equal(getLive(db, "A", gps, undefined, now).buses[0].next, "B");
});
test("GPS preserves north and fractional bearings, rejects invalid headings and flags stops", () => {
  const gps: Feed = {
    header: { timestamp: now },
    entity: [0, 91.25, 360, undefined, -1, 361, NaN].map((bearing, i) => ({
      id: String(i),
      vehicle: {
        trip,
        position: { latitude: 44.7, longitude: 10.7, bearing },
        timestamp: now,
        vehicle: { id: String(i) },
        current_stop_sequence: 2,
        stop_id: "B",
        current_status: i === 1 ? "STOPPED_AT" : "IN_TRANSIT_TO",
      },
    })),
  };
  const { buses } = getLive(db, "A", gps, undefined, now);
  assert.deepEqual(
    buses.map((b) => b.bearing),
    [0, 91.25, 0, null, null, null, null],
  );
  assert.equal(buses[0].stopped, false);
  assert.equal(buses[1].stopped, true);
});
test("direct and one transfer, enforce transfer time after delay", () => {
  const active = runs(db, undefined, now);
  assert.equal(plan(active, "A", "B", now)[0].length, 1);
  assert.equal(plan(active, "A", "C", now)[0].length, 2);
  const delayed = update();
  delayed.entity[0].trip_update!.stop_time_update!.push({
    stop_sequence: 2,
    stop_id: "B",
    arrival: { delay: 120 },
  });
  assert.equal(plan(runs(db, delayed, now), "A", "C", now).length, 0);
});
test("home journeys are ordered by departure, keep arrival estimates and advance after departure", () => {
  const [first] = runs(db, undefined, now);
  const second = {
    ...first,
    t: {
      ...first.t,
      id: "express",
      calls: first.t.calls.map((c, i) => ({
        ...c,
        dep: i === 0 ? c.dep + 60 : c.dep,
        arr: i === 1 ? c.arr - 180 : c.arr,
      })),
    },
  };
  assert.equal(plan([first, second], "A", "B", now)[0][0].trip, "express");
  assert.equal(
    plan([first, second], "A", "B", now, "departure")[0][0].trip,
    "T1",
  );
  assert.equal(
    plan([first, second], "A", "B", now + 121, "departure")[0][0].trip,
    "express",
  );
  const u = update();
  u.entity[0].trip_update!.stop_time_update!.push({
    stop_sequence: 2,
    stop_id: "B",
    arrival: { delay: 30 },
  });
  const { journeys } = getLive(db, "A", undefined, u, now, [
    { from: "A", to: "B" },
    { from: "B", to: "A" },
  ]);
  assert.equal(journeys[0].options[0][0].arrivalDelay, 30);
  assert.equal(journeys[0].options[0][0].until, now + 750);
  assert.equal(journeys[1].options.length, 0);
});

test("realtime feeds are asked again when the next publication is due", () => {
  const slot: { period: number; checked?: number } = { period: 30 };
  // A fresh feed is kept until just after upstream should publish the next one.
  assert.equal(patience(slot, 1000, undefined, 5, 0), 25500);
  // Once it is due, look often; ease off when upstream has stalled.
  assert.equal(patience(slot, 1000, 1000, 29, 25500), 2500);
  assert.equal(patience(slot, 1000, 1000, 70, 60000), 5000);
  assert.equal(patience(slot, 1000, 1000, 300, 290000), 12000);
  // A publication seen while watching closely adjusts the learned rhythm.
  patience(slot, 1020, 1000, 1, 292000);
  assert.equal(slot.period, 27);
  // After an idle gap the jump may span several publications and teaches nothing.
  patience(slot, 1110, 1020, 1, 400000);
  assert.equal(slot.period, 27);
});
