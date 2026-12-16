import { gps, updates, timetable, nextCheck } from "@/lib/source";
import { lineDetail } from "@/lib/gtfs";
import { getLive, plan, runs } from "@/lib/realtime";
import { MAX_JOURNEYS, STATION } from "@/lib/types";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ kind: string }> },
) {
  const { kind } = await params;
  const q = new URL(request.url).searchParams;
  const db = await timetable();
  if (!db)
    return Response.json(
      { error: process.env.BUSONE_CONTACT ? "unavailable" : "contact" },
      { status: 503 },
    );
  const now = () => Math.floor(Date.now() / 1000);
  switch (kind) {
    case "network":
      return Response.json(db.network, {
        headers: { "Cache-Control": "private, max-age=900" },
      });
    case "line": {
      const route = lineDetail(db, q.get("id") || "", q.get("trip") || "");
      // A trip's stops and shape only change with the timetable.
      if (route)
        return Response.json(route, {
          headers: { "Cache-Control": "private, max-age=600" },
        });
      break;
    }
    case "live": {
      const [v, u] = await Promise.all([gps(), updates()]);
      const destinations = q.getAll("to");
      const pairs = q
        .getAll("from")
        .slice(0, MAX_JOURNEYS)
        .map((from, i) => ({ from, to: destinations[i] }))
        .filter(
          ({ from, to }) =>
            db.groups.has(from) && db.groups.has(to) && from !== to,
        );
      return Response.json(
        {
          ...getLive(db, q.get("stop") || STATION, v, u, now(), pairs),
          wait: nextCheck(),
        },
        {
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
    case "plan": {
      const u = await updates(),
        time = now();
      return Response.json(
        plan(runs(db, u, time), q.get("from") || "", q.get("to") || "", time),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
  }
  return Response.json({ error: "not_found" }, { status: 404 });
}
