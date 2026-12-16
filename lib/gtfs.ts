import { parse } from "csv-parse/sync";
import { unzipSync, strFromU8 } from "fflate";
import {
  distance,
  type Network,
  type Line,
  type Point,
  type Stop,
  type Detail,
} from "./types";

export type Call = {
  point: Point;
  id: string;
  platform: string;
  seq: number;
  arr: number;
  dep: number;
  board: boolean;
  alight: boolean;
};
export type Trip = {
  id: string;
  line: string;
  to: string;
  shape: string;
  service: string;
  calls: Call[];
};
export type GTFS = {
  network: Network;
  trips: Map<string, Trip>;
  groups: Map<string, Stop>;
  shapes: Map<string, Point[]>;
  dates: Map<string, Set<string>>;
  variants: Map<string, Trip[]>;
};
type Row = Record<string, string>;
const palette: Record<string, string> = {
  "1": "#ed4256",
  "2": "#2463ef",
  "3": "#ba6130",
  "4": "#8c50db",
  "5": "#099f73",
  "6": "#ed9a0a",
  "7": "#f07822",
  "8": "#e34291",
  "9": "#059ed0",
  "10": "#627639",
  "11": "#526489",
  "12": "#008c92",
  "13": "#52a430",
  "14": "#244783",
  E: "#7554cd",
  E1: "#7554cd",
  E2: "#7554cd",
  G: "#d18a05",
  M: "#126abe",
};
function title(str: string) {
  return str
    .replace(/^REGGIO EMILIA - /i, "")
    .trim()
    .toLocaleLowerCase("it")
    .replace(/(^|[\s\-('/.])\p{L}/gu, (s) => s.toUpperCase())
    .replace(/\b(fs|av|peep|seta|inps|usp)\b/gi, (s) => s.toUpperCase());
}
export function seconds(t: string) {
  const [h, m, s] = t.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}
export function decodeGTFS(data: Uint8Array): GTFS {
  const files = unzipSync(data, { filter: (f) => f.name.endsWith(".txt") });
  const rows = (key: string): Row[] =>
    files[key + ".txt"]
      ? parse(strFromU8(files[key + ".txt"]), {
          columns: true,
          bom: true,
          skip_empty_lines: true,
        })
      : [];
  const lines: Line[] = rows("routes")
    .filter((r) => r.route_type === "3")
    .map((r) => {
      const no = r.route_short_name.replace(/^0+(?=\d)/, "");
      return {
        id: r.route_id,
        no,
        name: r.route_long_name,
        color:
          palette[no] ||
          (/^([A-F0-9]{6})$/i.test(r.route_color)
            ? "#" + r.route_color
            : "#324676"),
      };
    });
  const groups = new Map<string, Stop>(),
    named = new Map<string, Stop[]>();
  const stops: Stop[] = [];
  const platforms = new Map<string, Point>();
  for (const r of rows("stops")) {
    const point: Point = [+r.stop_lon, +r.stop_lat];
    platforms.set(r.stop_id, point);
    const list = named.get(r.stop_name) || [];
    let group = list.find((s) => distance(point, s.point) < 180);
    if (!group) {
      group = {
        id: r.stop_id,
        name: title(r.stop_name),
        point,
        platforms: [],
        lines: [],
      };
      list.push(group);
      named.set(r.stop_name, list);
      stops.push(group);
    }
    group.platforms.push(r.stop_id);
    groups.set(r.stop_id, group);
  }
  const dates = new Map<string, Set<string>>();
  function services(date: string) {
    if (!dates.has(date)) dates.set(date, new Set());
    return dates.get(date)!;
  }
  for (const r of rows("calendar")) {
    const days = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];
    const d = new Date(
      r.start_date.replace(/(....)(..)(..)/, "$1-$2-$3") + "T00:00:00Z",
    );
    for (let i = 0; i < 740; i++, d.setUTCDate(d.getUTCDate() + 1)) {
      const date = d.toISOString().slice(0, 10).replaceAll("-", "");
      if (date > r.end_date) break;
      if (r[days[d.getUTCDay()]] === "1") services(date).add(r.service_id);
    }
  }
  for (const r of rows("calendar_dates")) {
    const set = services(r.date);
    if (r.exception_type === "1") set.add(r.service_id);
    else set.delete(r.service_id);
  }
  const trips = new Map<string, Trip>();
  for (const r of rows("trips")) {
    if (!lines.some((l) => l.id === r.route_id)) continue;
    trips.set(r.trip_id, {
      id: r.trip_id,
      line: r.route_id,
      to: title(r.trip_headsign),
      shape: r.shape_id,
      service: r.service_id,
      calls: [],
    });
  }
  for (const r of rows("stop_times")) {
    const t = trips.get(r.trip_id),
      s = groups.get(r.stop_id);
    if (!t || !s) continue;
    if (!s.lines.includes(t.line)) s.lines.push(t.line);
    t.calls.push({
      point: platforms.get(r.stop_id)!,
      id: s.id,
      platform: r.stop_id,
      seq: +r.stop_sequence,
      arr: seconds(r.arrival_time || r.departure_time),
      dep: seconds(r.departure_time || r.arrival_time),
      board: r.pickup_type !== "1",
      alight: r.drop_off_type !== "1",
    });
  }
  const variants = new Map<string, Trip[]>();
  for (const l of lines) {
    const counts = new Map<string, { t: Trip; count: number }>();
    for (const t of trips.values())
      if (t.line === l.id && t.calls.length) {
        t.calls.sort((a, b) => a.seq - b.seq);
        t.to ||= groups.get(t.calls.at(-1)!.id)!.name;
        const key = t.shape + "|" + t.calls.map((c) => c.platform).join(",");
        const entry = counts.get(key) || { t, count: 0 };
        entry.count++;
        counts.set(key, entry);
      }
    variants.set(
      l.id,
      [...counts.values()].sort((a, b) => b.count - a.count).map((v) => v.t),
    );
  }
  const shapes = new Map<string, Point[]>();
  // BusOne generates a large, simple table with numeric coordinates.
  if (files["shapes.txt"]) {
    const [header, ...records] = strFromU8(files["shapes.txt"]).split(/\r?\n/);
    const keys = header.split(",").map((s) => s.replaceAll('"', ""));
    const [id, lon, lat, seq] = [
      "shape_id",
      "shape_pt_lon",
      "shape_pt_lat",
      "shape_pt_sequence",
    ].map((s) => keys.indexOf(s));
    const points = new Map<string, [number, number, number][]>();
    for (const record of records) {
      if (!record) continue;
      const cells = (
        record.includes('"') ? parse(record)[0] : record.split(",")
      ) as string[];
      const list = points.get(cells[id]) || [];
      list.push([+cells[seq], +cells[lon], +cells[lat]]);
      points.set(cells[id], list);
    }
    for (const [key, list] of points)
      shapes.set(
        key,
        list.sort((a, b) => a[0] - b[0]).map((p) => [p[1], p[2]]),
      );
  }
  const paths = ["RE01", "RE02", "RE04", "RE05", "RE07", "RE09"].flatMap(
    (line) => {
      const t = variants.get(line)?.[0],
        points = t && shapes.get(t.shape);
      return points
        ? [{ line, points, stations: t.calls.map((c) => c.id) }]
        : [];
    },
  );
  const network = {
    stops: stops.filter((s) => s.lines.length),
    lines,
    paths,
    end: [...dates.keys()].sort().at(-1) || "",
  };
  if (!network.stops.length || !network.end || !trips.size)
    throw Error("Invalid timetable");
  return { trips, groups, shapes, network, dates, variants };
}
export function lineDetail(
  db: GTFS,
  line: string,
  trip?: string,
): Detail | undefined {
  const choices = db.variants.get(line);
  if (!choices?.length) return;
  let t = trip ? db.trips.get(trip) : choices[0];
  if (!t || t.line !== line) t = choices[0];
  const patterns = choices.map((v) => ({
    trip: v.id,
    from: db.groups.get(v.calls[0].id)!.name,
    to: v.to,
  }));
  if (!patterns.some((p) => p.trip === t.id))
    patterns.unshift({
      trip: t.id,
      from: db.groups.get(t.calls[0].id)!.name,
      to: t.to,
    });
  return {
    line,
    trip: t.id,
    patterns,
    points: db.shapes.get(t.shape) || [],
    stops: t.calls.map(({ id, platform, seq, point }) => ({
      id,
      platform,
      seq,
      point,
    })),
  };
}
