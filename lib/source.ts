import { mkdir, readFile, rename, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { decodeGTFS, type GTFS } from "./gtfs";
import type { Feed } from "./realtime";

type Cache<T> = { value?: T; until: number; pending?: Promise<T | undefined> };
// A realtime feed also remembers how often upstream republishes it, in seconds.
type Rhythm = Cache<Feed> & { period: number; checked?: number };
const store = globalThis as typeof globalThis & {
  busFeeds?: { gtfs: Cache<GTFS>; gps: Rhythm; updates: Rhythm };
};
const cache = (store.busFeeds ??= {
  gtfs: { until: 0 },
  gps: { until: 0, period: 30 },
  updates: { until: 0, period: 10 },
});
const RETRY = 2500;
async function shared<T>(
  slot: Cache<T>,
  ttl: number | ((data: T) => number),
  loader: () => Promise<T>,
  background = false,
) {
  // Background slots keep serving the last value while a refresh is running.
  const stale = background ? slot.value : undefined;
  if (slot.pending) return stale ?? slot.pending;
  if (Date.now() < slot.until) return slot.value;
  slot.pending = loader()
    .then((data) => {
      slot.value = data;
      slot.until = Date.now() + (typeof ttl === "number" ? ttl : ttl(data));
      return data;
    })
    .catch((error) => {
      console.warn("Transit data unavailable", error.message);
      slot.until = Date.now() + 15000;
      return slot.value;
    })
    .finally(() => {
      slot.pending = undefined;
    });
  return stale ?? slot.pending;
}
async function request(resource: string, timeout: number) {
  const contact = process.env.BUSONE_CONTACT?.trim();
  if (!contact) throw Error("Missing BUSONE_CONTACT in .env.local");
  const response = await fetch("https://proxy.busone.app/seta-re/" + resource, {
    headers: {
      "X-BusOne-Use": "personal",
      "X-BusOne-Client": "Individual/ReggioBusLive; " + contact,
    },
    signal: AbortSignal.timeout(timeout),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw Error(resource + " HTTP " + response.status);
  return response;
}
// How long a feed can be served before upstream is asked again, in milliseconds.
// `age` is how old the feed was when it arrived; `seen` is the previous header timestamp.
export function patience(
  slot: { period: number; checked?: number },
  stamp: number,
  seen: number | undefined,
  age: number,
  now: number,
) {
  // Learn the rhythm only while watching closely, when a new feed cannot hide a skipped one.
  const gap = stamp - (seen ?? stamp);
  if (gap >= 5 && gap <= 120 && now - (slot.checked ?? 0) <= RETRY * 3)
    slot.period = Math.round(slot.period * 0.7 + gap * 0.3);
  slot.checked = now;
  const left = (slot.period - age) * 1000 + 500;
  if (left >= RETRY) return Math.min(left, slot.period * 1000);
  // The next publication is due: look often, then ease off if upstream has stalled.
  return age < slot.period * 2 ? RETRY : age < 120 ? 5000 : 12000;
}
// Upstream republishes each feed on a steady rhythm (positions about every 30 s, predictions
// about every 10 s). Asking right after a publication is due, instead of on a blind timer,
// passes a new fix on within seconds without sending upstream more requests.
function feed(slot: Rhythm, resource: string) {
  let wait = RETRY;
  return shared(
    slot,
    () => wait,
    async () => {
      const response = await request("gtfs-rt/" + resource + ".json", 8500);
      const data = (await response.json()) as Feed;
      if (!Array.isArray(data.entity) || !data.header?.timestamp)
        throw Error("Invalid realtime feed");
      // Measure age on the upstream clock, so a skewed local clock cannot shift the schedule.
      const sent = Date.parse(response.headers.get("date") || "") || Date.now();
      wait = patience(
        slot,
        data.header.timestamp,
        slot.value?.header.timestamp,
        Math.max(0, sent / 1000 - data.header.timestamp),
        Date.now(),
      );
      return data;
    },
  );
}
export const gps = () => feed(cache.gps, "vehicle-positions");
export const updates = () => feed(cache.updates, "trip-updates");
// Milliseconds until either realtime feed may have changed, so clients can time their next query.
export const nextCheck = () =>
  Math.max(0, Math.min(cache.gps.until, cache.updates.until) - Date.now());
const file = path.join(process.cwd(), ".cache", "gtfs.zip");
const interval = 6 * 3600000;
export const timetable = () =>
  shared(
    cache.gtfs,
    interval,
    async () => {
      const age = await stat(file)
        .then((s) => Date.now() - s.mtimeMs)
        .catch(() => Infinity);
      if (age < interval) {
        try {
          return decodeGTFS(await readFile(file));
        } catch {
          /* Fetch again if a cached ZIP is damaged. */
        }
      }
      try {
        const bytes = new Uint8Array(
          await (await request("gtfs.zip", 30000)).arrayBuffer(),
        );
        const db = decodeGTFS(bytes);
        try {
          await mkdir(path.dirname(file), { recursive: true });
          const temp = file + "." + process.pid + ".tmp";
          await writeFile(temp, bytes);
          await rename(temp, file);
        } catch {
          console.warn("Cannot write timetable cache");
        }
        return db;
      } catch (error) {
        if (cache.gtfs.value || age === Infinity) throw error;
        console.warn("Using last cached timetable");
        return decodeGTFS(await readFile(file));
      }
    },
    true,
  );
