"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Map as MapIcon,
  Navigation,
  Route,
  Star,
  Globe2,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  RefreshCw,
  Search,
  LocateFixed,
  MapPin,
  BusFront,
  TrainFront,
  ArrowUpRight,
  Clock3,
  Check,
  Waypoints,
  Bell,
  BellRing,
  X,
  Radio,
  Footprints,
  SlidersHorizontal,
  ALargeSmall,
  Minus,
  Plus,
} from "lucide-react";
import {
  type Network,
  type Live,
  type Line,
  type Bus,
  type Stop,
  type Point,
  type Detail,
  type Arrival,
  type Leg,
  type Journey,
  MAX_JOURNEYS,
  STATION,
  CENTER,
  clock,
  maps,
  distance,
  predicted,
} from "@/lib/types";
import { words, languages, bearingLabel, type Lang } from "@/lib/lang";
import Planner, { Badge, matches } from "./Planner";
import Journeys, { Delay, upcoming, matchBus } from "./Journeys";
import type { Focus } from "./TransitMap";
import { trackFor, type Ride } from "@/lib/tracking";
import StopTimeline from "./StopTimeline";
import { useJourneyMap } from "./useJourneyMap";
import {
  SIZE_KEY,
  SIZE_MIN,
  SIZE_MAX,
  SIZE_STEP,
  applySize,
  canResize,
  savedSize,
} from "@/lib/scale";
const TransitMap = dynamic(() => import("./TransitMap"), { ssr: false });
type Mode = "map" | "lines" | "saved" | "plan" | "near" | "line";
type Reminder = { key: string; time: number; stop: string; title: string };
const emptyBuses: Bus[] = [];
// Favorites come first: the site opens on the saved commutes.
const modes = [
  ["saved", Star],
  ["map", MapIcon],
  ["lines", Route],
  ["plan", Waypoints],
] as const;
const keyOf = (a: Arrival) => [a.date, a.trip, a.seq].join("/");
const timeNow = () => Math.floor(Date.now() / 1000);
const recent = (value: number | undefined, now: number) =>
  !!value && now - value < 180 && value <= now + 60;
export default function Page() {
  const [lang, setLang] = useState<Lang>("zh"),
    w = words[lang];
  const [net, setNet] = useState<Network>(),
    [live, setLive] = useState<Live>(),
    [problem, setProblem] = useState(""),
    [refresh, setRefresh] = useState(0),
    [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0),
    [id, setId] = useState(STATION);
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [expandedJourney, setExpandedJourney] = useState("");
  const [draft, setDraft] = useState<Journey>();
  const [mode, setMode] = useState<Mode>("saved"),
    [focus, setFocus] = useState<Focus>({}),
    [detail, setDetail] = useState<Detail>();
  const [lineReq, setLineReq] = useState<{
      line: string;
      trip: string;
      ride?: Ride;
      source: Mode;
    }>(),
    [vehicle, setVehicle] = useState("");
  const [query, setQuery] = useState(""),
    [platform, setPlatform] = useState(""),
    [filter, setFilter] = useState(""),
    [limit, setLimit] = useState(8),
    [open, setOpen] = useState(""),
    [reminder, setReminder] = useState<Reminder>();
  const [user, setUser] = useState<Point>(),
    [toast, setToast] = useState(""),
    [sheet, setSheet] = useState<"small" | "half" | "full">("full");
  const [size, setSize] = useState(100),
    [resizable, setResizable] = useState(false),
    [sizing, setSizing] = useState(false);
  const drag = useRef(0);
  const search = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => new Map(net?.lines.map((l) => [l.id, l])), [net]);
  const stops = useMemo(() => new Map(net?.stops.map((s) => [s.id, s])), [net]);
  const station = stops.get(id) || stops.get(STATION) || net?.stops[0];
  const gps = recent(live?.gps, now),
    predict = recent(live?.predictions, now);
  const buses = useMemo(
    () => (gps ? live!.buses.filter((b) => recent(b.time, now)) : emptyBuses),
    [gps, live, now],
  );
  const ride = lineReq?.ride;
  const bus = buses.find((b) =>
    ride
      ? b.trip === lineReq.trip &&
        b.date === ride.date &&
        b.line === lineReq.line
      : b.id === vehicle && (!lineReq?.trip || b.trip === lineReq.trip),
  );
  const track = useMemo(
    () => (detail ? trackFor(detail, ride) : undefined),
    [detail, ride],
  );
  // Re-read the current prediction, never count down a snapshot from a previous search.
  const boarding =
    ride && live && now - live.now < 180
      ? [
          ...(live.stop === ride.from ? live.arrivals : []),
          ...(live.journeys ?? []).flatMap((j) =>
            j.options.flat().filter((l) => l.from === ride.from),
          ),
        ].find(
          (a) =>
            a.trip === lineReq.trip &&
            a.line === lineReq.line &&
            a.seq === ride.seq &&
            a.date === ride.date &&
            predicted(a) >= now &&
            (a.delay == null || predict),
        )
      : undefined;
  const selectedJourney =
    mode === "saved" && !query.trim()
      ? journeys.find((j) => j.id === expandedJourney)
      : undefined;
  const previewPlan =
    selectedJourney && live && now - live.now < 180
      ? upcoming(live, selectedJourney, now)?.[0]
      : undefined;
  const preview = useJourneyMap(previewPlan, stops);
  const previewBus = previewPlan
    ?.map((leg) => matchBus(buses, leg))
    .find(Boolean);
  const highlights = new Set<string>();
  if (mode === "saved" && live && now - live.now < 180) {
    for (const j of selectedJourney ? [selectedJourney] : journeys) {
      for (const leg of upcoming(live, j, now)?.[0] || []) {
        const matched = matchBus(buses, leg);
        if (matched) highlights.add(matched.id);
      }
    }
  }
  // Fit once when entering Favorites, leaving later pans and zooms alone.
  const savedView = useRef(false);
  useEffect(() => {
    if (mode !== "saved" || preview) {
      savedView.current = false;
      return;
    }
    if (savedView.current || !live || !journeys.length || !stops.size) return;
    if (
      journeys.some(
        (j) => stops.has(j.from) && stops.has(j.to) && !upcoming(live, j, now),
      )
    )
      return;
    const points = journeys
      .flatMap((j) => [j.from, j.to])
      .flatMap((id) => (stops.get(id)?.point ? [stops.get(id)!.point] : []));
    for (const b of buses) if (highlights.has(b.id)) points.push(b.point);
    if (points.length) {
      savedView.current = true;
      setFocus({ points });
    }
  }, [mode, live, journeys, stops, buses, now, preview]);
  const counts = new Map<string, number>();
  buses.forEach((b) => {
    if (b.line) counts.set(b.line, (counts.get(b.line) || 0) + 1);
  });
  const arrivals =
    live?.stop === id
      ? live.arrivals
          .map((a) =>
            predict || a.delay === null
              ? a
              : { ...a, time: predicted(a) - a.delay, delay: null, margin: 0 },
          )
          .filter(
            (a) =>
              predicted(a) >= now - 20 &&
              (!filter || a.line === filter) &&
              (!platform || a.platform === platform),
          )
          .sort((a, b) => a.time - b.time)
      : [];
  const q = query.trim().toLowerCase();
  const nearby = useMemo(
    () =>
      user
        ? [...stops.values()]
            .sort((a, b) => distance(a.point, user) - distance(b.point, user))
            .slice(0, 20)
        : [],
    [user, stops],
  );
  useEffect(() => {
    setNow(timeNow());
    let language: Lang = "zh";
    try {
      const l = localStorage.getItem("language") as Lang;
      if (Object.hasOwn(words, l)) {
        language = l;
        setLang(l);
      }
      const home = localStorage.getItem("station");
      if (home) setId(home);
      const entries = JSON.parse(localStorage.getItem("journeys") || "[]");
      if (Array.isArray(entries))
        setJourneys(
          entries
            .filter(
              (j) =>
                j &&
                [j.id, j.name, j.from, j.to].every(
                  (v) => typeof v === "string" && v.length > 0,
                ),
            )
            .slice(0, MAX_JOURNEYS),
        );
    } catch {}
    if (canResize()) {
      setResizable(true);
      setSize(savedSize());
      applySize(savedSize());
      // A browser zoomed far in leaves too little width: point at the control, once.
      try {
        if (
          localStorage.getItem(SIZE_KEY) === null &&
          window.innerWidth < 340
        ) {
          localStorage.setItem(SIZE_KEY, "100");
          setToast(words[language].sizeHint);
        }
      } catch {}
    }
    const tick = setInterval(() => setNow(timeNow()), 3000);
    function keyboard(e: KeyboardEvent) {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key === "Escape") {
        setQuery("");
        search.current?.blur();
      }
    }
    document.addEventListener("keydown", keyboard);
    return () => {
      clearInterval(tick);
      document.removeEventListener("keydown", keyboard);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
  }, [lang]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const response = await fetch("/api/network"),
          data = await response.json();
        if (!alive) return;
        if (!response.ok) {
          setProblem(data.error);
          return;
        }
        const network: Network = data;
        setNet(network);
        setProblem("");
        const last = network.stops.find(
          (s) => s.id === localStorage.getItem("station"),
        );
        if (!net && last && last.id !== STATION)
          setFocus({ point: last.point, zoom: 14.5 });
        if (!network.stops.some((s) => s.id === id))
          setId(
            network.stops.find((s) => s.name === "Stazione FS")?.id ||
              network.stops[0].id,
          );
      } catch {
        if (alive) setProblem("error");
      }
    }
    if (!net) load();
    const timer = setInterval(load, net ? 3600000 : 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [!!net, refresh]);
  useEffect(() => {
    if (!net) return;
    let alive = true,
      pending = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function update() {
      if (pending) return;
      clearTimeout(timer);
      // A hidden tab stops asking; becoming visible again starts the cycle.
      if (document.hidden && !reminder) return;
      pending = true;
      setBusy(true);
      let wait = 10000;
      try {
        const params = new URLSearchParams({ stop: id });
        for (const j of journeys) {
          params.append("from", j.from);
          params.append("to", j.to);
        }
        const r = await fetch("/api/live?" + params, {
          signal: controller.signal,
        });
        if (!r.ok) throw Error();
        const data: Live = await r.json();
        if (!alive) return;
        setLive(data);
        setNow(timeNow());
        setProblem("");
        // Ask again just after the server expects a new publication, not on a blind timer.
        wait = Math.min(15000, Math.max(2500, (data.wait ?? 15000) + 200));
      } catch {
        if (alive) setProblem("live");
      } finally {
        pending = false;
        if (alive) {
          setBusy(false);
          timer = setTimeout(update, wait);
        }
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      alive = false;
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [net, id, refresh, !!reminder, journeys]);
  useEffect(() => {
    if (!lineReq) return;
    let alive = true;
    fetch(
      "/api/line?" +
        new URLSearchParams({ id: lineReq.line, trip: lineReq.trip }),
    )
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((d: Detail) => {
        if (!alive) return;
        setDetail(d);
        if (!vehicle && !lineReq.ride)
          setFocus({
            points: d.points.length
              ? d.points
              : d.stops.map((s) => stops.get(s.id)!.point),
          });
      })
      .catch(() => {
        if (alive) {
          setToast(w.error);
          change("lines");
        }
      });
    return () => {
      alive = false;
    };
  }, [lineReq]);
  useEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [id, query, mode, detail, filter]);
  useEffect(() => {
    if (!reminder || reminder.stop === id) return;
    const controller = new AbortController();
    async function check(alert: Reminder) {
      try {
        const res = await fetch(
          "/api/live?stop=" + encodeURIComponent(alert.stop),
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data: Live = await res.json();
        const a = data.arrivals.find((v) => keyOf(v) === alert.key);
        if (a)
          setReminder((v) =>
            v?.key === alert.key ? { ...v, time: a.time } : v,
          );
        else if (data.covered && data.now < alert.time - 20) {
          setReminder(undefined);
          setToast(w.lost);
        }
      } catch {
        /* Keep the last known time during a brief outage. */
      }
    }
    const timer = setInterval(() => check(reminder), 15000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [id, reminder?.key, w]);
  useEffect(() => {
    if (!reminder) return;
    const current =
      live?.stop === reminder.stop
        ? live.arrivals.find((a) => keyOf(a) === reminder.key)
        : undefined;
    if (
      !current &&
      live?.stop === reminder.stop &&
      live.now < reminder.time - 20 &&
      live.covered
    ) {
      setReminder(undefined);
      setToast(w.lost);
      return;
    }
    const time = current?.time || reminder.time;
    if (time - now <= 180) {
      setReminder(undefined);
      if (time < now - 60) return;
      const message = reminder.title + " · " + clock(time) + " · " + w.soon;
      setToast(message);
      if ("Notification" in window && Notification.permission === "granted")
        try {
          new Notification(message, { icon: "/bus-192.png?v=arrival" });
        } catch {}
    } else if (time !== reminder.time) setReminder({ ...reminder, time });
  }, [reminder, live, now, w]);
  useEffect(() => {
    if (!sizing) return;
    function away(e: PointerEvent) {
      if (!(e.target as Element).closest?.(".size")) setSizing(false);
    }
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [sizing]);
  function resize(next: number) {
    const value = Math.min(SIZE_MAX, Math.max(SIZE_MIN, next));
    setSize(value);
    applySize(value);
    try {
      localStorage.setItem(SIZE_KEY, String(value));
    } catch {}
  }
  function change(next: Mode) {
    setExpandedJourney("");
    setDraft(undefined);
    list.current?.scrollTo(0, 0);
    setMode(next);
    setDetail(undefined);
    setLineReq(undefined);
    setVehicle("");
    setQuery("");
    setFilter("");
    setPlatform("");
    setOpen("");
    setLimit(8);
    setSheet(next === "map" ? "half" : "full");
  }
  function editJourney(entry: Journey) {
    if (!entry.id && journeys.length >= MAX_JOURNEYS) {
      setToast(w.maxSaved);
      return;
    }
    change("plan");
    setDraft(entry);
  }
  function storeJourneys(next: Journey[]) {
    try {
      localStorage.setItem("journeys", JSON.stringify(next));
    } catch {
      setToast(w.failedSave);
      return;
    }
    setJourneys(next);
    change("saved");
  }
  function visit(stopId: string) {
    const s = stops.get(stopId);
    if (!s) return;
    change("map");
    setId(s.id);
    setFocus({ point: s.point, zoom: 14.5 });
    localStorage.setItem("station", s.id);
  }
  function showLeg(leg: Leg) {
    route(leg.line, leg.trip, matchBus(buses, leg), leg);
  }
  function selectBus(b: Bus) {
    if (b.id === bus?.id && detail) {
      setFocus({ point: b.point, zoom: 15, closeUp: true });
      return;
    }
    for (const j of journeys) {
      const leg = upcoming(live, j, now)?.[0]?.find(
        (l) => l.trip === b.trip && l.date === b.date && l.line === b.line,
      );
      if (leg) {
        showLeg(leg);
        return;
      }
    }
    route(b.line, b.trip, b);
  }
  function route(line: string, trip = "", b?: Bus, selection?: Ride) {
    if (!lines.has(line)) return;
    change("line");
    setSheet("half");
    setLineReq({ line, trip, ride: selection, source: mode });
    if (selection) setFocus({});
    if (b) {
      setVehicle(b.id);
      if (!selection) setFocus({ point: b.point, zoom: 15 });
    }
  }
  function locate() {
    if (!navigator.geolocation) {
      setToast(w.denied);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const point: Point = [coords.longitude, coords.latitude];
        setUser(point);
        change("near");
        setSheet("half");
        setFocus({ point, zoom: 15 });
      },
      () => setToast(w.denied),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }
  function alarm(a: Arrival, stop = id) {
    if (reminder?.key === keyOf(a)) {
      setReminder(undefined);
      return;
    }
    setReminder({
      key: keyOf(a),
      time: a.time,
      stop,
      title:
        lines.get(a.line)?.no + " · " + stops.get(stop)?.name + " → " + a.to,
    });
    if ("Notification" in window && Notification.permission === "default")
      Notification.requestPermission().catch(() => {});
    setToast(w.keep);
  }
  function home() {
    change("map");
    setFocus({ point: CENTER, zoom: 12.95 });
  }
  function stopRow(s: Stop) {
    return (
      <div className="stopRow" key={s.id}>
        <button className="listItem" onClick={() => visit(s.id)}>
          <MapPin size={19} />
          <span className="grow">
            {s.name}
            <small>
              {mode === "near" && user
                ? Math.round(distance(s.point, user)) + " m · "
                : ""}
              {s.platforms.join(" · ")}
            </small>
          </span>
        </button>
      </div>
    );
  }
  function lineRow(l: Line) {
    return (
      <button className="listItem" key={l.id} onClick={() => route(l.id)}>
        <Badge line={l} />
        <span className="grow">
          {l.name}
          <small>
            {w.vehicles} · {counts.get(l.id) ?? 0}
          </small>
        </span>
        <ChevronRight size={16} />
      </button>
    );
  }
  function departureTime(time: number) {
    const day = (t: number) =>
      new Date(t * 1000).toLocaleDateString("it", { timeZone: "Europe/Rome" });
    return (day(time) !== day(now) ? w.today + " " : "") + clock(time);
  }
  function arrivalRow(a: Arrival) {
    const left = Math.max(0, Math.ceil((a.time - now) / 60)),
      key = keyOf(a),
      active = key === open;
    return (
      <div className={"arrival " + (active ? "active" : "")} key={key}>
        <button
          className="arrMain"
          onClick={() => setOpen(active ? "" : key)}
          aria-expanded={active}
        >
          <Badge line={lines.get(a.line)} />
          <span className="grow">
            <strong title={a.to}>{a.to}</strong>
            <small>
              {clock(a.time)} <i /> {a.platform}
              <i /> <Delay delay={a.delay} w={w} />
              {reminder?.key === key && <BellRing size={14} />}
            </small>
          </span>
          <span className="eta">
            {a.delay !== null ? (
              <Radio size={15} strokeWidth={2.25} />
            ) : (
              <Clock3 size={14} />
            )}
            {left <= 1 ? (
              <b className="due">{w.due}</b>
            ) : left >= 60 ? (
              <b className="later">{departureTime(a.time)}</b>
            ) : (
              <>
                <b>{left}</b>
                {w.min}
              </>
            )}
          </span>
        </button>
        {active && (
          <div className="actions">
            <small>
              {w.platform} {a.platform} · {w.scheduled}{" "}
              {clock(predicted(a) - (a.delay || 0))}
              {!!a.margin &&
                " · " +
                  w.headroom.replace("{n}", String(Math.round(a.margin / 60)))}
            </small>
            <div>
              <button
                onClick={() =>
                  route(
                    a.line,
                    a.trip,
                    buses.find((b) => b.trip === a.trip && b.date === a.date),
                    { date: a.date, from: id, seq: a.seq },
                  )
                }
              >
                <Route size={15} />
                {w.details}
              </button>
              <button onClick={() => alarm(a)}>
                <Bell size={15} />
                {reminder?.key === key ? w.cancel : w.alert}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
  function board(s: Stop) {
    return (
      <>
        <div className="station">
          <div className="stationSymbol">
            {s.name.includes("Stazione") ? (
              <TrainFront size={25} />
            ) : (
              <BusFront size={26} />
            )}
          </div>
          <div className="grow">
            <h1>{s.name}</h1>
            <small>
              <MapPin size={14} />
              {Math.abs(s.point[0] - CENTER[0]) < 0.09 &&
              Math.abs(s.point[1] - CENTER[1]) < 0.06
                ? w.location
                : s.id}
            </small>
          </div>
        </div>
        <div className="shortcuts">
          <button onClick={locate}>
            <LocateFixed size={16} />
            {w.near}
          </button>
          <a target="_blank" rel="noreferrer" href={maps(s.point, "walking")}>
            <Footprints size={17} />
            {w.walk}
            <ArrowUpRight size={14} />
          </a>
        </div>
        <div className="boardTitle">
          <h2>{w.board}</h2>
          <label>
            <SlidersHorizontal size={15} />
            {lines.get(filter)?.no || w.all}
            <ChevronDown size={14} />
            <select
              aria-label={w.all}
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setOpen("");
                setLimit(8);
              }}
            >
              <option value="">{w.all}</option>
              {net!.lines
                .filter((l) => s.lines.includes(l.id))
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.no}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {s.platforms.length > 1 && (
          <div className="platforms" role="group" aria-label={w.platform}>
            {["", ...s.platforms].map((code) => (
              <button
                key={code}
                aria-pressed={code === platform}
                onClick={() => {
                  setPlatform(code);
                  setOpen("");
                  setLimit(8);
                }}
              >
                {code || w.any}
              </button>
            ))}
          </div>
        )}
        {live?.stop === s.id && !live.covered && (
          <div className="warn">{w.expired}</div>
        )}
        {live?.stop === s.id && !predict && (
          <div className="warn">{w.offline}</div>
        )}
        {arrivals.length ? (
          arrivals.slice(0, limit).map(arrivalRow)
        ) : (
          <p className="empty">
            {live?.stop !== s.id ? (problem ? w.error : w.loading) : w.busy}
          </p>
        )}
        {arrivals.length > 8 && (
          <button
            className="textBtn"
            onClick={() => setLimit(limit < arrivals.length ? limit + 12 : 8)}
          >
            {limit < arrivals.length ? (
              <>
                {w.more}
                <ChevronDown size={16} />
              </>
            ) : (
              <>
                {w.less}
                <ChevronUp size={16} />
              </>
            )}
          </button>
        )}
      </>
    );
  }
  function panel() {
    if (!net || !station)
      return (
        <div className="empty">
          {problem === "contact" ? w.contact : problem ? w.error : w.loading}
          {problem && (
            <button className="textBtn" onClick={() => setRefresh(refresh + 1)}>
              {w.retry}
            </button>
          )}
        </div>
      );
    if (q) {
      const results = net.stops
        .filter((s) => matches(s, q))
        .sort(
          (a, b) =>
            Number(b.name.toLowerCase().startsWith(q)) -
              Number(a.name.toLowerCase().startsWith(q)) ||
            b.lines.length - a.lines.length,
        );
      const routes = net.lines
        .filter(
          (l) =>
            l.no.toLowerCase().startsWith(q) ||
            l.id.toLowerCase() === q ||
            l.name.toLowerCase().includes(q),
        )
        .sort(
          (a, b) =>
            Number(b.no.toLowerCase() === q) - Number(a.no.toLowerCase() === q),
        );
      return (
        <div className="results">
          {routes.length > 0 && (
            <>
              <h2>{w.lines}</h2>
              {routes.slice(0, 6).map(lineRow)}
            </>
          )}
          {results.length > 0 && (
            <>
              <h2>{w.stops}</h2>
              {results.slice(0, 50).map(stopRow)}
            </>
          )}
          {!routes.length && !results.length && (
            <p className="empty">{w.empty}</p>
          )}
        </div>
      );
    }
    if (mode === "map") return board(station);
    if (mode === "saved")
      return (
        <Journeys
          items={journeys}
          onAlarm={(leg) => alarm(leg, leg.from)}
          isArmed={(leg) => reminder?.key === keyOf(leg)}
          open={expandedJourney}
          onToggle={(key) => {
            setExpandedJourney(key);
            // On phones the map only slides in while a commute is open.
            setSheet(key ? "half" : "full");
          }}
          parts={preview?.parts}
          stops={stops}
          lines={lines}
          live={live}
          now={now}
          buses={buses}
          w={w}
          start={station.id}
          onEdit={editJourney}
          onRoute={showLeg}
          error={!!problem}
        />
      );
    if (mode === "plan")
      return (
        <Planner
          key={draft ? "draft" : "plan"}
          draft={draft}
          onEdit={editJourney}
          onBack={() => change("saved")}
          onDelete={(key) =>
            storeJourneys(journeys.filter((j) => j.id !== key))
          }
          onSave={(entry) =>
            storeJourneys(
              entry.id
                ? journeys.map((j) => (j.id === entry.id ? entry : j))
                : [...journeys, { ...entry, id: Date.now().toString() }],
            )
          }
          start={station}
          stops={stops}
          lines={lines}
          w={w}
          onLine={showLeg}
        />
      );
    if (mode === "line")
      return (
        <div className="results">
          <button
            className="back"
            onClick={() => {
              if (!ride) change("lines");
              else if (lineReq.source === "saved") change("saved");
              else home();
            }}
          >
            <ChevronLeft size={17} />
            {ride ? (lineReq.source === "saved" ? w.saved : w.map) : w.lines}
          </button>
          {detail ? (
            <>
              <div className="lineTitle">
                <Badge line={lines.get(detail.line)} />
                <b>{boarding?.to || lines.get(detail.line)?.name}</b>
                {boarding && (
                  <button
                    className="icon"
                    aria-label={
                      reminder?.key === keyOf(boarding) ? w.cancel : w.alert
                    }
                    onClick={() => alarm(boarding, ride!.from)}
                  >
                    {reminder?.key === keyOf(boarding) ? (
                      <BellRing size={18} />
                    ) : (
                      <Bell size={18} />
                    )}
                  </button>
                )}
              </div>
              {(vehicle || ride) && (
                <div className="busInfo">
                  {boarding && (
                    <div className="rideETA">
                      <div>
                        <b>{stops.get(ride!.from)?.name}</b>
                        <small>
                          {w.boarding} · {boarding.platform} ·{" "}
                          {boarding.delay == null ? w.scheduled : w.live}
                        </small>
                      </div>
                      <b>
                        {Math.ceil((boarding.time - now) / 60) >= 60
                          ? departureTime(boarding.time)
                          : boarding.time - now <= 60
                            ? w.startsSoon
                            : Math.ceil((boarding.time - now) / 60) +
                              " " +
                              w.min}
                      </b>
                    </div>
                  )}
                  {bus ? (
                    <>
                      <strong>
                        <BusFront size={24} />
                        {w.bus} #{bus.id} · {now - bus.time} {w.ago}
                      </strong>
                      <Delay delay={bus.delay} w={w} />
                      <div className="busHeading">
                        {bus.to && (
                          <b>
                            {w.heading} {bus.to}
                          </b>
                        )}
                        <span>{bearingLabel(bus.bearing, w)}</span>
                      </div>
                      <button
                        onClick={() => {
                          setFocus({
                            point: bus.point,
                            zoom: 15,
                            closeUp: true,
                          });
                          setSheet("half");
                        }}
                        className="followBus"
                        title={w.show}
                      >
                        <span>
                          {bus.stopped ? w.atStop : w.next} ·{" "}
                          {stops.get(bus.next)?.name || "—"}
                        </span>
                        <b>
                          <Navigation size={15} />
                          {w.followBus}
                        </b>
                      </button>
                    </>
                  ) : (
                    w.noPos
                  )}
                </div>
              )}
              {!ride && (
                <label className="direction">
                  {w.direction}
                  <select
                    value={detail.trip}
                    onChange={(e) => route(detail.line, e.target.value)}
                  >
                    {detail.patterns.map((p, i) => (
                      <option value={p.trip} key={p.trip}>
                        {p.from} → {p.to} ({i + 1})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <StopTimeline
                key={detail.trip}
                detail={detail}
                stops={stops}
                bus={bus}
                track={track}
                w={w}
                visit={visit}
                overview={() => {
                  setFocus({ points: track?.path ?? detail.points });
                  setSheet("half");
                }}
              />
            </>
          ) : (
            <p>{w.loading}</p>
          )}
        </div>
      );
    return (
      <div className="results">
        <h2>{w[mode]}</h2>
        {mode === "lines" ? net.lines.map(lineRow) : nearby.map(stopRow)}
      </div>
    );
  }
  const stamp = Math.max(live?.gps || 0, live?.predictions || 0);
  return (
    <main className={sheet} data-mode={q ? "search" : mode}>
      <header>
        <button className="logo" onClick={home}>
          <img src="/icon.svg?v=arrival" width="40" height="40" alt="" />
          <span>
            Reggio Bus <em>Live</em>
          </span>
        </button>
        <nav>
          {modes.map(([key, Icon]) => (
            <button
              key={key}
              className={
                (draft || (mode === "line" && lineReq?.source === "saved")
                  ? "saved"
                  : mode === "line"
                    ? "lines"
                    : mode === "near"
                      ? "map"
                      : mode) === key
                  ? "current"
                  : ""
              }
              onClick={() => {
                change(key);
                if (key === "map" && station)
                  setFocus(
                    station.id === STATION
                      ? {}
                      : { point: station.point, zoom: 14.5 },
                  );
              }}
            >
              <Icon size={18} />
              {w[key]}
            </button>
          ))}
        </nav>
        <div className="status">
          <span
            className={"dot " + (gps && predict && !problem ? "" : "idle")}
          />
          <span>
            {!live ? (
              problem ? (
                w.error
              ) : (
                w.loading
              )
            ) : !gps ? (
              w.gpsOff
            ) : !predict || problem ? (
              w.offline
            ) : (
              <>
                <span className="updated">{w.update} </span>
                {new Date(stamp * 1000).toLocaleTimeString("it-IT", {
                  timeZone: "Europe/Rome",
                })}
              </>
            )}
          </span>
          <button
            className="icon"
            aria-label={w.reload}
            title={w.reload}
            onClick={() => setRefresh(refresh + 1)}
          >
            <RefreshCw className={busy ? "spin" : ""} size={16} />
          </button>
        </div>
        {resizable && (
          <div className="size">
            <button
              className="icon"
              aria-label={w.pageSize}
              title={w.pageSize}
              aria-expanded={sizing}
              onClick={() => setSizing(!sizing)}
            >
              <ALargeSmall size={20} />
            </button>
            {sizing && (
              <div className="sizeMenu pop">
                <small>{w.pageSize}</small>
                <div>
                  <button
                    aria-label={w.smaller}
                    disabled={size <= SIZE_MIN}
                    onClick={() => resize(size - SIZE_STEP)}
                  >
                    <Minus size={18} />
                  </button>
                  <b>{size}%</b>
                  <button
                    aria-label={w.larger}
                    disabled={size >= SIZE_MAX}
                    onClick={() => resize(size + SIZE_STEP)}
                  >
                    <Plus size={18} />
                  </button>
                </div>
                {size !== 100 && (
                  <button className="resetSize" onClick={() => resize(100)}>
                    {w.resetSize}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <label className="lang">
          <Globe2 size={18} />
          {languages[lang]}
          <ChevronDown size={14} />
          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => {
              const value = e.target.value as Lang;
              setLang(value);
              localStorage.setItem("language", value);
            }}
          >
            {Object.entries(languages).map(([v, label]) => (
              <option value={v} key={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </header>
      <section className="stage">
        {net && (
          <TransitMap
            net={net}
            lines={lines}
            user={user}
            focus={focus}
            stop={mode === "map" ? station : undefined}
            buses={buses}
            detail={detail}
            selected={previewBus?.id ?? bus?.id}
            track={preview?.track ?? track}
            highlights={highlights}
            favorites={mode === "saved" && journeys.length > 0}
            w={w}
            onStop={visit}
            onBus={selectBus}
            locate={locate}
            home={home}
          />
        )}
        <div className="sidebar">
          <div className="search">
            <Search size={21} />
            <input
              ref={search}
              placeholder={w.search}
              value={query}
              onFocus={() => setSheet("full")}
              onChange={(e) => {
                setQuery(e.target.value);
                setSheet("full");
              }}
            />
            {query ? (
              <button aria-label={w.close} onClick={() => setQuery("")}>
                <X size={18} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </div>
          <section className="card">
            <div
              className="handle"
              onTouchStart={(e) => {
                drag.current = e.touches[0].clientY;
              }}
              onTouchEnd={(e) => {
                const delta = e.changedTouches[0].clientY - drag.current;
                if (Math.abs(delta) > 30)
                  setSheet(
                    delta > 0
                      ? sheet === "full"
                        ? "half"
                        : "small"
                      : sheet === "small"
                        ? "half"
                        : "full",
                  );
              }}
            >
              <button
                aria-label={sheet === "full" ? w.collapse : w.expand}
                onClick={() => setSheet(sheet === "half" ? "full" : "half")}
              >
                <i />
              </button>
            </div>
            <div ref={list} className="scroll">
              {panel()}
            </div>
          </section>
        </div>
        {live && gps && (
          <div className="stats">
            <BusFront size={18} />
            <b>{buses.length}</b>
            {w.vehicles}
            <i />
            <Route size={17} />
            <b>{counts.size}</b>
            {w.running}
          </div>
        )}
        {(toast || reminder) && (
          <div className="toast">
            <BellRing size={18} />
            {toast || reminder?.title + " · " + clock(reminder!.time)}
            <button
              aria-label={w.close}
              onClick={() => (toast ? setToast("") : setReminder(undefined))}
            >
              <X size={17} />
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
