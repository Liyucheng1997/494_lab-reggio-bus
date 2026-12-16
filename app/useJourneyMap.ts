import { useEffect, useMemo, useState } from "react";
import { trackFor, type Track } from "@/lib/tracking";
import type { Detail, Plan, Stop } from "@/lib/types";

// Keep map geometry stable across countdown ticks and ETA-only updates.
export function useJourneyMap(
  plan: Plan | undefined,
  stops: Map<string, Stop>,
) {
  const [details, setDetails] = useState<Detail[]>([]);
  const key = JSON.stringify(
    (plan || []).map(
      ({ line, trip, from, end, seq, endSeq, date, platform }) => ({
        line,
        trip,
        from,
        end,
        seq,
        endSeq,
        date,
        platform,
      }),
    ),
  );
  const legs = useMemo(
    () =>
      JSON.parse(key) as Pick<
        Plan[number],
        | "line"
        | "trip"
        | "from"
        | "end"
        | "seq"
        | "endSeq"
        | "date"
        | "platform"
      >[],
    [key],
  );

  useEffect(() => {
    if (!legs.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all(
      legs.map(async ({ line, trip }) => {
        try {
          const res = await fetch(
            "/api/line?" + new URLSearchParams({ id: line, trip }),
            { signal },
          );
          if (!res.ok) return;
          const d: Detail = await res.json();
          if (d.line === line && d.trip === trip) return d;
        } catch {
          // The stop catalogue still supplies both pins during a line-service outage.
        }
      }),
    ).then((result) => {
      if (!signal.aborted) setDetails(result.filter((d): d is Detail => !!d));
    });
    return () => controller.abort();
  }, [legs]);

  return useMemo(() => {
    if (!legs.length) return;
    const parts = legs.map((leg) => {
      const detail = details.find(
        (d) => d.trip === leg.trip && d.line === leg.line,
      );
      return { detail, segment: detail && trackFor(detail, leg) };
    });
    const a = legs[0],
      b = legs.at(-1)!;
    const from = stops.get(a.from),
      to = stops.get(b.end);
    if (!from || !to) return;
    const paths = parts.flatMap((part) =>
      part.segment ? [part.segment.path] : [],
    );
    const track: Track = {
      personal: true,
      start: 0,
      end: 1,
      origin: parts[0].segment?.origin ?? {
        id: a.from,
        point: from.point,
        seq: a.seq,
        platform: a.platform,
      },
      destination: parts.at(-1)?.segment?.destination ?? {
        id: b.end,
        point: to.point,
        seq: b.endSeq,
        platform: b.end,
      },
      path: paths.flat(),
      paths,
    };
    return { track, parts };
  }, [legs, details, stops]);
}
