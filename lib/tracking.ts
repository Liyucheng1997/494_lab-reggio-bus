import { distance, type Bus, type Detail, type Leg, type Point } from "./types";

export type Ride = Pick<Leg, "date" | "from" | "seq"> &
  Partial<Pick<Leg, "end" | "endSeq">>;
export type Track = {
  start: number;
  end: number;
  origin: Detail["stops"][number];
  destination: Detail["stops"][number];
  path: Point[];
  paths?: Point[][];
  personal: boolean;
};

// Use stop sequence to distinguish repeated visits to the same stop on a loop.
export function trackFor(detail: Detail, ride?: Ride): Track | undefined {
  const { stops, points } = detail;
  if (stops.length < 2) return;
  const index = (id: string, seq: number | undefined, after: number) => {
    const matches = stops.flatMap((s, i) =>
      s.id === id && i > after ? [i] : [],
    );
    return (
      matches.find((i) => stops[i].seq === seq) ??
      (matches.length === 1 ? matches[0] : -1)
    );
  };
  const start = ride ? index(ride.from, ride.seq, -1) : 0;
  const end = ride?.end
    ? index(ride.end, ride.endSeq, start)
    : stops.length - 1;
  if (start < 0 || end <= start) return;
  let path = points;
  if (points.length && (start !== 0 || end !== stops.length - 1)) {
    // Find successive stops in travel order so intersecting branches don't reverse the leg.
    let cursor = 0,
      first = 0;
    for (let i = 0; i <= end; i++) {
      let best = Infinity;
      for (let j = cursor; j < points.length; j++) {
        const d = distance(stops[i].point, points[j]);
        if (d < best) {
          best = d;
          cursor = j;
        }
        if (best < 40 && d > 150) break;
      }
      if (i === start) first = cursor;
    }
    path = points.slice(first, cursor + 1);
  }
  if (path.length < 2) path = stops.slice(start, end + 1).map((s) => s.point);
  return {
    start,
    end,
    origin: stops[start],
    destination: stops[end],
    path,
    personal: !!ride,
  };
}

export function vehicleIndex(detail: Detail, bus?: Bus) {
  if (!bus || (bus.trip && bus.trip !== detail.trip)) return -1;
  const exact = detail.stops.findIndex(
    (s) => s.seq === bus.nextSeq && (!bus.next || s.id === bus.next),
  );
  if (exact >= 0) return exact;
  const hits = detail.stops.flatMap((s, i) => (s.id === bus.next ? [i] : []));
  return hits.length === 1 ? hits[0] : -1;
}

export function timelineRows(count: number, keys: number[], compact: boolean) {
  const visible = new Set(keys.filter((i) => i >= 0 && i < count));
  const current = keys[2];
  if (current > 0) visible.add(current - 1);
  if (current >= 0 && current + 1 < count) visible.add(current + 1);
  const first = compact && visible.size ? Math.min(...visible) : 0;
  const last = compact && visible.size ? Math.max(...visible) : count - 1;
  const rows: { index: number; hidden: number }[] = [];
  for (let i = first; i <= last; i++) {
    if (!compact || visible.has(i)) rows.push({ index: i, hidden: 0 });
    else if (rows.at(-1)?.hidden) rows.at(-1)!.hidden++;
    else rows.push({ index: i, hidden: 1 });
  }
  return rows;
}
