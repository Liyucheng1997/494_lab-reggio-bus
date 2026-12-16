import type { GTFS, Trip, Call } from "./gtfs";
import {
  predicted,
  type Arrival,
  type Bus,
  type Plan,
  type Leg,
  type Live,
} from "./types";

type Descriptor = {
  trip_id: string;
  start_date: string;
  route_id: string;
  schedule_relationship?: string;
};
type Event = { time?: number; delay?: number };
type Update = {
  stop_sequence: number;
  stop_id: string;
  arrival?: Event;
  departure?: Event;
  schedule_relationship?: string;
};
type TU = { trip: Descriptor; stop_time_update?: Update[]; timestamp?: number };
type VP = {
  trip?: Descriptor;
  position?: { longitude: number; latitude: number; bearing?: number };
  current_status?: string;
  timestamp: number;
  stop_id: string;
  current_stop_sequence: number;
  vehicle: { id: string };
};
export type Feed = {
  header: { timestamp: number };
  entity: { id: string; trip_update?: TU; vehicle?: VP }[];
};
export type Run = {
  t: Trip;
  date: string;
  base: number;
  updates?: Map<number, Update>;
};
export const MAX_AGE = 180;
// A prediction rests on a GPS fix that can be 50 s old before upstream replaces it, and the
// page receives it up to 10 s later. Realtime boarding times are shown this much earlier:
// leaving a minute too soon costs less than missing the bus.
export const MARGIN = 60;
const formatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const day = (now: number) =>
  formatter.format(now * 1000).replaceAll("-", "");
// GTFS service times are seconds since local noon minus 12 hours, including 24:xx trips.
export function midnight(date: string) {
  const utc =
    Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), 12) /
    1000;
  const hour = Number(
    new Intl.DateTimeFormat("it-IT", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Europe/Rome",
    }).format(utc * 1000),
  );
  return utc - hour * 3600;
}
export function fresh(timestamp: number, now: number) {
  return timestamp > 0 && timestamp <= now + 60 && now - timestamp <= MAX_AGE;
}
export function event(c: Call, r: Run, depart = false) {
  const u = r.updates?.get(c.seq);
  if (u?.schedule_relationship === "SKIPPED") return null;
  const scheduled = r.base + (depart ? c.dep : c.arr);
  const e =
    u?.schedule_relationship === "NO_DATA"
      ? undefined
      : depart
        ? u?.departure || u?.arrival
        : u?.arrival || u?.departure;
  const time = e?.time ?? scheduled + (e?.delay ?? 0);
  const delay = e ? (e.delay ?? time - scheduled) : null;
  return { time, delay };
}
export function runs(db: GTFS, feed: Feed | undefined, now: number) {
  const changes = new Map<string, TU>();
  if (feed && fresh(feed.header.timestamp, now))
    for (const e of feed.entity) {
      const u = e.trip_update;
      if (u) changes.set(u.trip.start_date + u.trip.trip_id, u);
    }
  const active: Run[] = [];
  const today = day(now),
    base = midnight(today);
  for (const date of [day(base - 3600 * 6), today, day(base + 3600 * 36)]) {
    const services = db.dates.get(date);
    if (!services) continue;
    const start = midnight(date);
    for (const t of db.trips.values()) {
      if (!services.has(t.service) || !t.calls.length) continue;
      const u = changes.get(date + t.id);
      if (["CANCELED", "DELETED"].includes(u?.trip.schedule_relationship || ""))
        continue;
      const updates = u
        ? new Map(u.stop_time_update?.map((s) => [s.stop_sequence, s]))
        : undefined;
      active.push({ date, t, base: start, updates });
    }
  }
  return active;
}
function arrival(c: Call, r: Run, depart = false): Arrival | null {
  const info = event(c, r, depart);
  if (!info || !c.board) return null;
  return {
    trip: r.t.id,
    date: r.date,
    line: r.t.line,
    to: r.t.to,
    platform: c.platform,
    seq: c.seq,
    time: info.time - (info.delay === null ? 0 : MARGIN),
    delay: info.delay,
    margin: info.delay === null ? 0 : MARGIN,
  };
}
export function getLive(
  db: GTFS,
  stop: string,
  positions: Feed | undefined,
  updates: Feed | undefined,
  now: number,
  pairs: { from: string; to: string }[] = [],
): Live {
  const active = runs(db, updates, now),
    arrivals: Arrival[] = [],
    buses: Bus[] = [];
  const byTrip = new Map(active.map((r) => [r.date + r.t.id, r]));
  for (const r of active) {
    for (const [index, c] of r.t.calls.entries()) {
      if (c.id !== stop || index === r.t.calls.length - 1) continue;
      const a = arrival(c, r, index === 0);
      // Keep a bus listed until it is really due, not only until its earlier shown time.
      if (a && predicted(a) >= now - 20 && a.time <= now + 86400)
        arrivals.push(a);
    }
  }
  arrivals.sort((a, b) => a.time - b.time);
  if (positions && fresh(positions.header.timestamp, now))
    for (const e of positions.entity) {
      const v = e.vehicle,
        p = v?.position;
      if (
        !v ||
        !p ||
        !fresh(v.timestamp, now) ||
        !Number.isFinite(p.latitude) ||
        !Number.isFinite(p.longitude)
      )
        continue;
      const trip = v.trip?.trip_id || "",
        date = v.trip?.start_date || "",
        r = byTrip.get(date + trip);
      const c = r?.t.calls.find((c) => c.seq === v.current_stop_sequence);
      buses.push({
        id: v.vehicle?.id || e.id,
        line: v.trip?.route_id || "",
        trip,
        date,
        point: [p.longitude, p.latitude],
        bearing:
          typeof p.bearing === "number" && p.bearing >= 0 && p.bearing <= 360
            ? p.bearing % 360
            : null,
        stopped: v.current_status === "STOPPED_AT",
        time: v.timestamp,
        next: db.groups.get(v.stop_id)?.id || c?.id || "",
        nextSeq: v.current_stop_sequence ?? null,
        to: db.trips.get(trip)?.to || "",
        delay: r && c ? (event(c, r)?.delay ?? null) : null,
      });
    }
  return {
    now,
    gps: positions?.header.timestamp || 0,
    predictions: updates?.header.timestamp || 0,
    buses,
    arrivals,
    stop,
    covered: db.dates.has(day(now)),
    journeys: pairs.map(({ from, to }) => ({
      from,
      to,
      options: plan(active, from, to, now, "departure"),
    })),
  };
}
// Earliest departures with zero or one transfer at a grouped stop.
export function plan(
  active: Run[],
  from: string,
  to: string,
  now: number,
  order: "arrival" | "departure" = "arrival",
): Plan[] {
  if (from === to) return [];
  const horizon = now + (order === "departure" ? 24 : 6) * 3600;
  const first = new Map<string, Leg[]>(),
    results: Plan[] = [];
  for (const r of active) {
    let start: Arrival | null = null;
    for (const c of r.t.calls) {
      if (start && c.alight) {
        const end = event(c, r);
        if (end && end.time >= start.time) {
          const leg = {
            ...start,
            from,
            end: c.id,
            endSeq: c.seq,
            until: end.time,
            arrivalDelay: end.delay,
          };
          if (c.id === to) {
            results.push([leg]);
            break;
          }
          const options = first.get(c.id) || [];
          options.push(leg);
          first.set(c.id, options);
        }
      }
      if (c.id === from) {
        const a = arrival(c, r, true);
        if (a && predicted(a) >= now && a.time <= horizon) start = a;
      }
    }
  }
  for (const r of active) {
    let end: ReturnType<typeof event> = null;
    let endSeq = 0;
    for (let i = r.t.calls.length - 1; i >= 0; i--) {
      const c = r.t.calls[i];
      if (c.id === to && c.alight) {
        end = event(c, r);
        endSeq = c.seq;
        continue;
      }
      if (!end || !first.has(c.id)) continue;
      const a = arrival(c, r, true);
      if (!a || a.time > end.time || predicted(a) < now) continue;
      for (const leg of first.get(c.id)!) {
        if (
          a.time - leg.until < 240 ||
          a.time - leg.until > 2700 ||
          a.trip === leg.trip ||
          a.line === leg.line
        )
          continue;
        results.push([
          leg,
          {
            ...a,
            from: c.id,
            end: to,
            endSeq,
            until: end.time,
            arrivalDelay: end.delay,
          },
        ]);
      }
    }
  }
  const unique = new Map<string, Plan>();
  for (const p of results.sort(
    (a, b) =>
      a.at(-1)!.until - b.at(-1)!.until ||
      a.length - b.length ||
      b[0].time - a[0].time,
  )) {
    const key = p.map((l) => l.date + ":" + l.trip).join("/");
    if (!unique.has(key)) unique.set(key, p);
  }
  const choices = [...unique.values()];
  if (order === "departure") {
    // Keep distinct upcoming departures, avoiding detours beaten by a later direct bus.
    const departures = new Map<string, Plan>();
    let latestDirect = -Infinity;
    for (const p of choices) {
      if (p.length === 1) latestDirect = Math.max(latestDirect, p[0].time);
      else if (p[0].time <= latestDirect) continue;
      const key = p[0].date + ":" + p[0].trip;
      if (!departures.has(key)) departures.set(key, p);
    }
    return [...departures.values()]
      .sort((a, b) => a[0].time - b[0].time)
      .slice(0, 3);
  }
  const direct = choices.find((p) => p.length === 1);
  const top = choices.slice(0, 5);
  if (direct && !top.includes(direct)) top.push(direct);
  return top;
}
