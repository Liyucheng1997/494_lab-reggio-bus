import { useState } from "react";
import { BusFront, ChevronRight, Ellipsis, Scan } from "lucide-react";
import type { Bus, Detail, Stop } from "@/lib/types";
import type { Labels } from "@/lib/lang";
import { timelineRows, vehicleIndex, type Track } from "@/lib/tracking";

export default function StopTimeline({
  detail,
  stops,
  bus,
  track,
  w,
  visit,
  overview,
}: {
  detail: Detail;
  stops: Map<string, Stop>;
  bus?: Bus;
  track?: Track;
  w: Labels;
  visit: (id: string) => void;
  overview: () => void;
}) {
  const [compact, setCompact] = useState(!!track?.personal || !!bus);
  const current = vehicleIndex(detail, bus);
  const keys = [track?.start ?? -1, track?.end ?? -1, current];
  const rows = timelineRows(
    detail.stops.length,
    keys,
    compact && keys.some((k) => k >= 0),
  );
  const marker = rows.findIndex((r) => r.index === current);
  function remaining(index: number) {
    if (current < 0 || index < current || !bus) return null;
    const count = index - current + (bus.stopped ? 0 : 1);
    return <small>{count === 0 ? w.atStop : count + " " + w.stopUnit}</small>;
  }
  return (
    <section className="stopTrack">
      {track && (
        <button className="rideEnds" title={w.routeView} onClick={overview}>
          <span>
            <i className="startDot" />
            <span className="endpointName">
              {stops.get(track.origin.id)?.name}
            </span>
            {remaining(track.start)}
          </span>
          <span>
            <i className="endDot" />
            <span className="endpointName">
              {stops.get(track.destination.id)?.name}
            </span>
            {remaining(track.end)}
          </span>
          <Scan size={18} />
        </button>
      )}
      <div className="trackTitle">
        <h2>
          {w.variants} · {detail.stops.length}
        </h2>
        <button onClick={() => setCompact(!compact)}>
          {compact ? w.allStops : w.keyStops}
        </button>
      </div>
      <div className="trackRows">
        {rows.map(({ index, hidden }) => {
          const s = detail.stops[index];
          if (hidden > 1)
            return (
              <button
                key={"gap" + index}
                className="trackGap"
                onClick={() => setCompact(false)}
              >
                <Ellipsis size={15} />
                {hidden} {w.stopUnit}
              </button>
            );
          const first = index === track?.start,
            last = index === track?.end,
            active = current === index;
          const label = first
            ? track?.personal
              ? w.boarding
              : w.from
            : last
              ? track?.personal
                ? w.alighting
                : w.to
              : "";
          return (
            <button
              key={s.seq}
              className={[
                "timeline",
                first ? "boarding" : "",
                last ? "alighting" : "",
                active ? "approaching" : "",
              ].join(" ")}
              onClick={() => visit(s.id)}
              title={stops.get(s.id)?.name}
            >
              <i />
              <span className="stopName">{stops.get(s.id)?.name}</span>
              {label && <b>{label}</b>}
              {active && (
                <b className="nextTag">{bus?.stopped ? w.atStop : w.next}</b>
              )}
              <ChevronRight size={14} />
            </button>
          );
        })}
        {bus && marker >= 0 && (
          <div
            className="movingBus"
            aria-hidden="true"
            style={{
              top: `calc(var(--row) * ${marker + (bus.stopped || marker === 0 ? 0.5 : 0)})`,
            }}
          >
            <BusFront size={16} />
          </div>
        )}
      </div>
    </section>
  );
}
