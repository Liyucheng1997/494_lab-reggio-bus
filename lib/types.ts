export type Point = [number, number]; // longitude, latitude
export type Stop = {
  id: string;
  name: string;
  point: Point;
  platforms: string[];
  lines: string[];
};
export type Line = { id: string; no: string; name: string; color: string };
export type Path = { line: string; points: Point[]; stations: string[] };
export type Network = {
  stops: Stop[];
  lines: Line[];
  paths: Path[];
  end: string;
};
export type Arrival = {
  trip: string;
  date: string;
  line: string;
  to: string;
  platform: string;
  seq: number;
  time: number;
  delay: number | null;
  // Seconds a realtime boarding time is shown ahead of the prediction.
  margin?: number;
};
// When the bus itself is expected, without the safety margin.
export const predicted = (a: Arrival) => a.time + (a.margin || 0);
export type Bus = {
  id: string;
  line: string;
  trip: string;
  date: string;
  point: Point;
  bearing: number | null;
  stopped: boolean;
  time: number;
  next: string;
  nextSeq: number | null;
  to: string;
  delay: number | null;
};
export type Live = {
  now: number;
  gps: number;
  predictions: number;
  buses: Bus[];
  arrivals: Arrival[];
  stop: string;
  covered: boolean;
  journeys: { from: string; to: string; options: Plan[] }[];
  // Milliseconds until the server expects newer realtime data.
  wait?: number;
};
export type Journey = { id: string; name: string; from: string; to: string };
export const MAX_JOURNEYS = 8;
export type Pattern = { trip: string; to: string; from: string };
export type Detail = {
  line: string;
  trip: string;
  patterns: Pattern[];
  points: Point[];
  stops: { id: string; platform: string; seq: number; point: Point }[];
};
export type Leg = Arrival & {
  from: string;
  end: string;
  endSeq: number;
  until: number;
  arrivalDelay: number | null;
};
export type Plan = Leg[];
export const STATION = "RE310124";
export const CENTER: Point = [10.631, 44.697];
export const clock = (time: number) =>
  new Date(time * 1000).toLocaleTimeString("it-IT", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Rome",
  });
export function distance(a: Point, b: Point) {
  return (
    Math.hypot(
      (a[0] - b[0]) * Math.cos(((a[1] + b[1]) * Math.PI) / 360),
      a[1] - b[1],
    ) * 111195
  );
}
export function maps(to: Point, mode: "transit" | "walking", from?: Point) {
  return (
    "https://www.google.com/maps/dir/?api=1&travelmode=" +
    mode +
    "&destination=" +
    to[1] +
    "," +
    to[0] +
    (from ? "&origin=" + from[1] + "," + from[0] : "")
  );
}
