import type { GTFS } from "./gtfs";
import { event, getLive, runs, type Feed } from "./realtime";
import { distance, type Bus, type Point } from "./types";

// The commute that /api/widget draws on the phone's home screen.
export const LINES = ["RE02", "RE08"];
export const WAYS = {
  work: { name: "上班", from: "RE310124", to: "RE310240" },
  home: { name: "下班", from: "RE310240", to: "RE310124" },
};
export type Way = keyof typeof WAYS;
export type Ride = {
  trip: string;
  date: string;
  line: string;
  time: number;
  until: number;
  delay: number | null;
  // Stops until the bus reaches the boarding stop, and the one it reaches next.
  left?: number;
  next?: string;
};
type Station = { id: string; seq: number; point: Point };
type Sighting = { next: string; before?: string; at: number };
const MIN = 60;

// Without a trip on the vehicle, its place between two stops and its last move tell its
// direction. Returns the stops left until `board`, or nothing when it is not on its way there.
export function approach(
  bus: Bus,
  stops: Station[],
  board: number,
  before?: string,
) {
  const at = stops.findIndex((s) => s.id === bus.next);
  if (at < 0 || at > board) return;
  let vote = 0;
  const here = distance(bus.point, stops[at].point);
  if (at > 0 && here > 80) {
    const detour = (i: number) =>
      stops[i]
        ? (distance(bus.point, stops[i].point) + here) /
          Math.max(1, distance(stops[i].point, stops[at].point))
        : Infinity;
    const behind = detour(at - 1),
      ahead = detour(at + 1);
    if (behind < ahead - 0.25) vote++;
    else if (ahead < behind - 0.25) vote--;
  }
  const was = before ? stops.findIndex((s) => s.id === before) : -1;
  if (was >= 0 && was !== at) vote += at > was ? 2 : -2;
  if (vote < 0) return;
  return { left: board - at + 1, sure: vote > 0 };
}

export function commute(
  db: GTFS,
  positions: Feed | undefined,
  updates: Feed | undefined,
  way: Way,
  now: number,
  seen = new Map<string, Sighting>(),
): Ride[] {
  const { from, to } = WAYS[way];
  const active = new Map(
    runs(db, updates, now).map((r) => [r.date + r.t.id, r]),
  );
  const live = getLive(db, from, positions, updates, now);
  const rides: Ride[] = [];
  for (const a of live.arrivals) {
    if (!LINES.includes(a.line)) continue;
    // Some runs end before the other stop.
    const r = active.get(a.date + a.trip);
    const c = r?.t.calls.find((c) => c.id === to && c.seq > a.seq && c.alight);
    const end = r && c && event(c, r);
    if (!end) continue;
    rides.push({
      trip: a.trip,
      date: a.date,
      line: a.line,
      time: a.time,
      until: end.time,
      delay: a.delay,
    });
  }
  const place = (ride: Ride | undefined, left: number, next: string) => {
    if (!ride || left < 1 || (ride.left && ride.left <= left)) return;
    ride.left = left;
    ride.next = db.groups.get(next)?.name;
  };
  for (const bus of live.buses) {
    if (!LINES.includes(bus.line)) continue;
    const last = seen.get(bus.id);
    if (last?.next !== bus.next)
      seen.set(bus.id, { next: bus.next, before: last?.next, at: now });
    const same = rides.filter((x) => x.line === bus.line);
    if (bus.trip) {
      const ride = same.find((x) => x.trip === bus.trip && x.date === bus.date);
      const calls = (ride && db.trips.get(ride.trip)?.calls) || [];
      const board = calls.findIndex((c) => c.id === from);
      const at = calls.findIndex((c) => c.seq === bus.nextSeq);
      if (at >= 0) place(ride, board - at + 1, calls[at].id);
      continue;
    }
    const stops = (same[0] && db.trips.get(same[0].trip)?.calls) || [];
    const board = stops.findIndex((c) => c.id === from);
    const move = seen.get(bus.id)!;
    const near = approach(
      bus,
      stops,
      board,
      now - move.at < 15 * MIN ? move.before : undefined,
    );
    if (!near) continue;
    // About a minute and a half for each stop: only a bus that suits the timetable is matched.
    const miss = (x: Ride) => Math.abs(x.time - now - near.left * 1.5 * MIN);
    const ride = same
      .filter((x) => miss(x) < (near.sure ? 10 : 4) * MIN)
      .sort((a, b) => miss(a) - miss(b))[0];
    place(ride, near.left, bus.next);
  }
  return rides;
}
