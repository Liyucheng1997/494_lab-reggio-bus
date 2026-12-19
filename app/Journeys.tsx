import { useLayoutEffect, useRef, useState } from "react";
import {
  House,
  Bell,
  BellRing,
  ArrowUpRight,
  ArrowDownUp,
  Map as MapIcon,
  BriefcaseBusiness,
  Bookmark,
  ChevronRight,
  MapPin,
  Pencil,
  Plus,
  Radio,
  Clock3,
  BusFront,
} from "lucide-react";
import {
  type Bus,
  type Journey,
  type Plan,
  type Live,
  type Line,
  type Stop,
  type Detail,
  clock,
  distance,
  predicted,
  MAX_JOURNEYS,
} from "@/lib/types";
import type { Labels } from "@/lib/lang";
import { Badge } from "./Planner";
import { vehicleIndex, type Track } from "@/lib/tracking";

export function Delay({ delay, w }: { delay: number | null; w: Labels }) {
  if (delay === null) return <span>{w.scheduled}</span>;
  const n = Math.round(Math.abs(delay) / 60);
  if (Math.abs(delay) < 60) return <span className="green">{w.on}</span>;
  return (
    <span className={delay > 0 ? "orange" : "blue"}>
      {delay > 0 ? w.late : w.early} {n} {w.min}
    </span>
  );
}

function date(time: number) {
  return new Date(time * 1000).toLocaleDateString("sv-SE", {
    timeZone: "Europe/Rome",
  });
}
export function upcoming(
  live: Live | undefined,
  journey: Journey,
  now: number,
) {
  return live?.journeys
    ?.find((j) => j.from === journey.from && j.to === journey.to)
    ?.options.filter((p) => predicted(p[0]) >= now);
}
export function matchBus(buses: Bus[], leg: Plan[number]) {
  return buses.find(
    (b) => b.trip === leg.trip && b.date === leg.date && b.line === leg.line,
  );
}
export default function Journeys({
  items,
  open,
  onToggle,
  parts,
  stops,
  lines,
  live,
  now,
  buses,
  w,
  start,
  onEdit,
  onAlarm,
  isArmed,
  onRoute,
  error,
}: {
  items: Journey[];
  open: string;
  onToggle: (id: string) => void;
  parts?: { detail?: Detail; segment?: Track }[];
  stops: Map<string, Stop>;
  lines: Map<string, Line>;
  live?: Live;
  now: number;
  buses: Bus[];
  w: Labels;
  start: string;
  onAlarm: (leg: Plan[number]) => void;
  isArmed: (leg: Plan[number]) => boolean;
  onEdit: (draft: Journey) => void;
  onRoute: (leg: Plan[number]) => void;
  error: boolean;
}) {
  const [selectedId, setSelectedId] = useState("");
  const firstItem = items.find((j) => j.id === selectedId);
  const ordered = firstItem
    ? [firstItem, ...items.filter((j) => j !== firstItem)]
    : items;
  const active = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!open || !active.current) return;
    const card = active.current;
    const scroller = card.closest(".scroll");
    if (!scroller) return;
    function align() {
      const rect = card.getBoundingClientRect(),
        bounds = scroller!.getBoundingClientRect();
      if (
        rect.top < bounds.top ||
        rect.bottom > bounds.bottom ||
        window.innerWidth <= 760
      ) {
        scroller!.scrollTop += rect.top - bounds.top - 6;
      }
    }
    align();
    // On phones the sheet is still shrinking to make room for the map; align again once it settles.
    const settled = setTimeout(align, 320);
    return () => clearTimeout(settled);
  }, [open]);
  function add(name: string) {
    const reverse = items.length === 1 ? items[0] : undefined;
    onEdit({
      id: "",
      name,
      from: reverse?.to || start,
      to: reverse?.from || "",
    });
  }
  function times(p: Plan) {
    const a = p[0],
      z = p.at(-1)!;
    return (
      <span className="tripTimes">
        {date(a.time) !== date(now) && <small>{w.today}</small>}
        {clock(a.time)} <span>→</span>
        {date(a.time) !== date(z.until) && <small>+1</small>}
        {clock(z.until)}
        {z.arrivalDelay == null && <small>({w.scheduled})</small>}
      </span>
    );
  }
  function summary(j: Journey, featured: boolean) {
    if (!stops.has(j.from) || !stops.has(j.to))
      return <small>{w.invalidStops}</small>;
    const options = upcoming(live, j, now);
    if (!live || !options) return <small>{error ? w.error : w.loading}</small>;
    if (
      now - live.now >= 180 ||
      (options.some((p) =>
        p.some((l) => l.delay != null || l.arrivalDelay != null),
      ) &&
        now - live.predictions >= 180)
    )
      return <small>{w.offline}</small>;
    const p = options[0];
    if (!p) return <small>{live.covered ? w.noJourney : w.expired}</small>;
    const first = p[0],
      last = p.at(-1)!;
    const minutes = Math.ceil((first.time - now) / 60);
    const expanded = open === j.id;
    const armed = isArmed(first);
    const ticket = featured && !expanded;
    const badges = p.map((l) => (
      <Badge key={l.trip} line={lines.get(l.line)} />
    ));
    const countdown =
      minutes <= 1 ? (
        <b className="due">{w.startsSoon}</b>
      ) : minutes < 60 ? (
        <>
          <b>{minutes}</b>
          {ticket ? w.departIn : w.min}
        </>
      ) : (
        <>
          <b className="later">{Math.floor(minutes / 60)}</b>
          {w.hour}
          {minutes % 60 > 0 && (
            <>
              <b className="later">{minutes % 60}</b>
              {w.min}
            </>
          )}
        </>
      );
    const liveIcon =
      first.delay != null ? <Radio size={15} /> : <Clock3 size={15} />;
    return (
      <>
        {ticket && (
          <div className="ticketTools">
            <small>
              {liveIcon}
              {first.delay != null ? w.live : w.scheduled}
            </small>
            <button
              className={"icon" + (armed ? " armed" : "")}
              title={armed ? w.cancel : w.alert}
              aria-label={armed ? w.cancel : w.alert}
              aria-pressed={armed}
              onClick={() => onAlarm(first)}
            >
              {armed ? <BellRing size={18} /> : <Bell size={18} />}
            </button>
          </div>
        )}
        <button
          className="tripSummary"
          aria-expanded={expanded}
          aria-label={
            j.name + " · " + clock(first.time) + " → " + clock(p.at(-1)!.until)
          }
          onClick={() => onToggle(expanded ? "" : j.id)}
        >
          {ticket ? (
            <>
              <span className="ticketHead">
                <span className="eta">{countdown}</span>
                <span className="ticketLine">
                  <span>{badges}</span>
                  <small>
                    {w.heading} {first.to}
                  </small>
                </span>
              </span>
              <span className="ticketStops">
                <span className="place">{stops.get(j.from)?.name}</span>
                <strong>
                  {date(first.time) !== date(now) && <small>{w.today}</small>}
                  {clock(first.time)}
                </strong>
                <small>
                  {w.platform} {first.platform}
                </small>
                <span className="place end">{stops.get(j.to)?.name}</span>
                <strong>
                  {date(first.time) !== date(last.until) && <small>+1</small>}
                  {clock(last.until)}
                  {last.arrivalDelay == null && <small>{w.scheduled}</small>}
                </strong>
              </span>
            </>
          ) : (
            <>
              {badges}
              {times(p)}
              {minutes < 360 && (
                <span className="eta">
                  {liveIcon}
                  {countdown}
                </span>
              )}
            </>
          )}
        </button>
        <small className="tripStatus">
          <Delay delay={first.delay} w={w} />
          {p.length > 1 && (
            <>
              <span>·</span>
              {w.transfer} × 1
            </>
          )}
          {!expanded && options.length > 1 && (
            <span className="nextTimes">
              {w.moreDepartures}
              {options.slice(1, 3).map((next) => (
                <b key={next[0].date + next[0].trip}>{clock(next[0].time)}</b>
              ))}
            </span>
          )}
        </small>
        {p.map((l, index) => {
          const bus = matchBus(buses, l),
            stop = bus && stops.get(bus.next),
            origin = stops.get(l.from);
          const meters =
            bus && origin ? distance(bus.point, origin.point) : null;
          const part = expanded ? parts?.[index] : undefined;
          const current = part?.detail ? vehicleIndex(part.detail, bus) : -1;
          const count =
            part?.segment && current >= 0 && bus
              ? part.segment.start - current + (bus.stopped ? 0 : 1)
              : null;
          return (
            <div key={l.trip} className="legDetails">
              {expanded && (
                <div className="tripLeg">
                  <b>
                    {lines.get(l.line)?.no} · {w.heading} {l.to}
                  </b>
                  <div className="legStop boardHere">
                    <b>{w.boarding}</b>
                    <strong>{clock(l.time)}</strong>
                    <span title={origin?.name}>{origin?.name}</span>
                    <Delay w={w} delay={l.delay} />
                  </div>
                  <div className="legStop leaveHere">
                    <b>{w.alighting}</b>
                    <strong>{clock(l.until)}</strong>
                    <span title={stops.get(l.end)?.name}>
                      {stops.get(l.end)?.name}
                    </span>
                    <Delay w={w} delay={l.arrivalDelay} />
                  </div>
                  <small className="legPlatform">
                    {w.platform} {l.platform}
                  </small>
                  {bus && meters != null && (
                    <small className="legLocation">
                      <BusFront size={21} />#{bus.id}
                      {count != null && count > 0 && (
                        <b>· {w.boardingIn.replace("{n}", String(count))}</b>
                      )}{" "}
                      · {w.distanceFromStop}{" "}
                      {meters >= 1000
                        ? (meters / 1000).toFixed(1) + " km"
                        : Math.round(meters) + " m"}
                    </small>
                  )}
                </div>
              )}
              <button
                className={"tripGPS " + (bus ? "" : "missing")}
                onClick={() => onRoute(l)}
                title={w.details}
              >
                {ticket ? <MapIcon size={18} /> : <MapPin size={14} />}
                {p.length > 1 && <b>{lines.get(l.line)?.no}</b>}
                <span>
                  {ticket
                    ? bus
                      ? w.viewBus
                      : w.details
                    : bus
                      ? stop
                        ? (bus.stopped ? w.atStop : w.next) + " · " + stop.name
                        : w.bus + " #" + bus.id
                      : w.noGPS}
                </span>
                <small>
                  {bus
                    ? Math.max(0, now - bus.time) + " " + w.ago
                    : ticket
                      ? w.noGPS
                      : w.details}
                </small>
                {ticket ? (
                  <ArrowUpRight size={17} />
                ) : (
                  <ChevronRight size={14} />
                )}
              </button>
            </div>
          );
        })}
        {expanded && options.length > 1 && (
          <div className="laterTrips">
            <small>{w.moreDepartures}</small>
            {options.slice(1).map((next) => (
              <button
                key={next[0].date + next[0].trip}
                onClick={() => onRoute(next[0])}
              >
                {next.map((l) => (
                  <Badge key={l.trip} line={lines.get(l.line)} />
                ))}
                {times(next)}
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
        )}
      </>
    );
  }
  return (
    <section className="journeys">
      <div className="journeyBar">
        <div className="cityTitle">
          <small>REGGIO EMILIA</small>
          <h2>{w.commutes}</h2>
        </div>
        {items.length > 0 && items.length < MAX_JOURNEYS && (
          <button
            className="icon blue"
            aria-label={w.newJourney}
            title={w.newJourney}
            onClick={() =>
              add(
                items.length === 1 && items[0].name === w.goHome
                  ? w.work
                  : items.length === 1 && items[0].name === w.work
                    ? w.goHome
                    : "",
              )
            }
          >
            <Plus size={20} />
          </button>
        )}
      </div>
      {!items.length && (
        <div className="firstTrip">
          <p>{w.emptyTrips}</p>
          <div className="presets">
            <button onClick={() => add(w.goHome)}>
              <House size={18} />
              {w.goHome}
            </button>
            <button onClick={() => add(w.work)}>
              <BriefcaseBusiness size={18} />
              {w.work}
            </button>
          </div>
        </div>
      )}
      {ordered.map((j, i) => {
        const featured = i === 0 && !open;
        const Icon =
          j.name === w.goHome
            ? House
            : j.name === w.work
              ? BriefcaseBusiness
              : Bookmark;
        return (
          <article
            className={
              "journey" +
              (open === j.id ? " expanded" : featured ? " ticket" : "")
            }
            key={j.id}
            onClick={(event) => {
              if ((event.target as Element).closest("button")) return;
              event.currentTarget
                .querySelector<HTMLButtonElement>(".tripSummary")
                ?.click();
            }}
            ref={open === j.id ? active : undefined}
          >
            <div className="journeyTitle">
              <i>
                <Icon size={17} />
              </i>
              <b>{j.name}</b>
              <small>
                <span title={stops.get(j.from)?.name}>
                  {stops.get(j.from)?.name}
                </span>
                {" → "}
                <span title={stops.get(j.to)?.name}>
                  {stops.get(j.to)?.name}
                </span>
              </small>
              {!featured && !open && (
                <button
                  className="featureTrip"
                  title={w.showFirst}
                  aria-label={w.showFirst + " · " + j.name}
                  onClick={(e) => {
                    e.currentTarget.closest(".scroll")?.scrollTo(0, 0);
                    setSelectedId(j.id);
                  }}
                >
                  <ArrowDownUp size={17} />
                </button>
              )}
              <button
                className="icon"
                title={w.editJourney}
                aria-label={w.editJourney + " · " + j.name}
                onClick={() => onEdit(j)}
              >
                <Pencil size={15} />
              </button>
            </div>
            {summary(j, featured)}
          </article>
        );
      })}
    </section>
  );
}
