"use client";
import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import {
  ArrowUpRight,
  BusFront,
  Check,
  Layers3,
  LocateFixed,
  Minus,
  Plus,
  TrainFront,
  House,
} from "lucide-react";
import { baseStyle } from "@/lib/style";
import {
  CENTER,
  type Network,
  type Line,
  type Stop,
  type Bus,
  type Detail,
  type Point,
} from "@/lib/types";
import { bearingLabel, type Labels } from "@/lib/lang";
import type { Track } from "@/lib/tracking";

export type Focus = {
  point?: Point;
  zoom?: number;
  points?: Point[];
  closeUp?: boolean;
};
type Props = {
  net: Network;
  lines: Map<string, Line>;
  buses: Bus[];
  stop?: Stop;
  focus: Focus;
  user?: Point;
  detail?: Detail;
  track?: Track;
  selected?: string;
  highlights: Set<string>;
  favorites: boolean;
  w: Labels;
  onStop: (id: string) => void;
  onBus: (b: Bus) => void;
  locate: () => void;
  home: () => void;
};
const mobile = () => window.innerWidth <= 760;
// Animate only between observed fixes; never project the bus beyond its latest GPS point.
function useMovingPoint(bus?: Bus) {
  const [fix, setFix] = useState<{ id: string; point: Point }>();
  const previous = useRef<Bus | undefined>(undefined);
  useEffect(() => {
    const last = previous.current;
    previous.current = bus;
    if (
      !bus ||
      last?.id !== bus.id ||
      last.trip !== bus.trip ||
      bus.time - last.time > 120 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setFix(bus);
      return;
    }
    const start = performance.now(),
      [x, y] = last.point;
    let frame: number;
    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / 1100);
      setFix({
        id: bus.id,
        point: [
          x + (bus.point[0] - x) * progress,
          y + (bus.point[1] - y) * progress,
        ],
      });
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [bus?.id, bus?.trip, bus?.time]);
  return fix && fix.id === bus?.id ? fix.point : bus?.point;
}
function padding() {
  const small = mobile();
  return {
    left: small ? 25 : Math.min(innerWidth * 0.33, 398) + 65,
    right: small ? 25 : 65,
    top: small ? 85 : 55,
    bottom: small ? Math.round(innerHeight * 0.39) : 55,
  };
}
function fitTrip(
  map: maplibregl.Map,
  track: Track,
  vehicles: Bus[],
  duration: number,
) {
  const bounds = new maplibregl.LngLatBounds();
  for (const point of [
    ...track.path,
    track.origin.point,
    track.destination.point,
  ])
    bounds.extend(point);
  for (const bus of vehicles) bounds.extend(bus.point);
  const pad = padding(),
    height = map.getContainer().clientHeight;
  const inset = mobile()
    ? {
        left: 52,
        right: 66,
        top: 118,
        bottom: Math.min(height * 0.48 + 68, height - 160),
      }
    : { ...pad, left: pad.left + 20, top: 85, bottom: 98, right: 98 };
  map.fitBounds(bounds, { padding: inset, duration, maxZoom: 16 });
}
export default function TransitMap({
  net,
  lines,
  buses,
  stop,
  focus,
  user,
  detail,
  track,
  selected,
  highlights,
  favorites,
  w,
  onStop,
  onBus,
  locate,
  home,
}: Props) {
  const node = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map>();
  const [error, setError] = useState(false);
  const [, redraw] = useState(0);
  const [menu, setMenu] = useState(false);
  const [layers, setLayers] = useState({
    buses: true,
    stops: true,
    traces: true,
  });
  const callback = useRef(onStop);
  callback.current = onStop;
  useEffect(() => {
    if (!node.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: node.current,
        center: CENTER,
        zoom: 12.9,
        minZoom: 8,
        maxZoom: 19,
        style: baseStyle(),
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        renderWorldCopies: false,
      });
    } catch {
      setError(true);
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.on("error", (e) => {
      if (
        !m.getSource("tiles") ||
        (!m.isSourceLoaded("tiles") && e.error?.message?.includes("planet"))
      )
        setError(true);
    });
    m.on("style.load", () => setMap(m));
    m.on("move", () => redraw((v) => v + 1));
    m.on("click", (e) => {
      setMenu(false);
      if (!m.getLayer("stops")) return;
      const { x, y } = e.point;
      const hit = m.queryRenderedFeatures(
        [
          [x - 6, y - 6],
          [x + 6, y + 6],
        ],
        { layers: ["stops"] },
      )[0];
      if (hit) callback.current(hit.properties!.id);
    });
    m.on("mouseenter", "stops", () => (m.getCanvas().style.cursor = "pointer"));
    m.on("mouseleave", "stops", () => (m.getCanvas().style.cursor = ""));
    return () => {
      m.remove();
    };
  }, []);
  const zoom = map?.getZoom() ?? 13,
    allStops = zoom > 14.1;
  useEffect(() => {
    if (!map) return;
    const paths = detail
      ? [
          {
            line: detail.line,
            points: detail.points,
            stations: detail.stops.map((s) => s.id),
          },
        ]
      : net.paths;
    const visibleStops = new Map(
      paths.flatMap((p) =>
        (p.stations || []).map((id) => [id, p.line] as const),
      ),
    );
    const stops = new Set(detail?.stops.map((s) => s.id));
    const traces = layers.traces && !(track?.personal && !detail) ? paths : [];
    const routeSource = map.getSource("lines") as GeoJSONSource;
    routeSource.setData({
      type: "FeatureCollection",
      features: traces
        .filter((p) => p.points.length > 1)
        .map<GeoJSON.Feature<GeoJSON.LineString>>((p) => ({
          type: "Feature",
          properties: {
            directed: !!detail && !track?.personal,
            color:
              track?.personal || favorites
                ? "#c3c4b5"
                : lines.get(p.line)?.color,
          },
          geometry: { type: "LineString", coordinates: p.points },
        }))
        .concat(
          track?.personal && layers.traces
            ? (track.paths ?? [track.path])
                .filter((path) => path.length > 1)
                .map<GeoJSON.Feature<GeoJSON.LineString>>((path) => ({
                  type: "Feature",
                  properties: { color: "#115445", directed: true },
                  geometry: { type: "LineString", coordinates: path },
                }))
            : [],
        ),
    });
    const stationSource = map.getSource("stations") as GeoJSONSource;
    stationSource.setData({
      type: "FeatureCollection",
      features: layers.stops
        ? net.stops.flatMap((s) => {
            const line = detail ? detail.line : visibleStops.get(s.id);
            if (
              detail ? !stops.has(s.id) : !allStops && (!line || !layers.traces)
            )
              return [];
            return [
              {
                type: "Feature" as const,
                properties: {
                  id: s.id,
                  name: s.name,
                  onRoute: !!detail,
                  color:
                    (track?.personal && !detail) || favorites
                      ? "#a3aa96"
                      : layers.traces && line
                        ? lines.get(line)?.color
                        : "#778675",
                },
                geometry: { type: "Point" as const, coordinates: s.point },
              },
            ];
          })
        : [],
    });
  }, [net, lines, map, detail, track, favorites, layers, allStops]);
  const first = useRef(true);
  const following = useRef(false);
  const selectedBus = buses.find((b) => b.id === selected);
  const vehicles = buses.filter(
    (b) => b.id === selected || highlights.has(b.id),
  );
  const fixKey = vehicles.map((b) => b.id + ":" + b.time).join(",");
  const movingPoint = useMovingPoint(selectedBus);
  const overview = useRef(false);
  useEffect(() => {
    if (!map) return;
    function stopFollowing(e: { originalEvent?: unknown }) {
      if (!e.originalEvent) return;
      following.current = false;
    }
    map.on("dragstart", stopFollowing);
    map.on("zoomstart", stopFollowing);
    return () => {
      map.off("dragstart", stopFollowing);
      map.off("zoomstart", stopFollowing);
    };
  }, [map]);
  useEffect(() => {
    if (!map) return;
    const duration = first.current ? 0 : 520;
    first.current = false;
    const pad = padding();
    overview.current = !!track?.personal && (favorites || !focus.closeUp);
    if (track && overview.current) {
      fitTrip(map, track, vehicles, duration);
    } else if (focus.points?.length) {
      const bounds = new maplibregl.LngLatBounds();
      for (const point of focus.points) bounds.extend(point);
      map.fitBounds(bounds, {
        padding:
          favorites && mobile()
            ? {
                left: 50,
                right: 64,
                top: 110,
                bottom: map.getContainer().clientHeight * 0.51 + 55,
              }
            : pad,
        maxZoom: 15,
        duration,
      });
    } else {
      const center =
        focus.point ||
        (mobile()
          ? net.stops.find((s) => s.name === "Stazione FS")?.point
          : CENTER) ||
        CENTER;
      map.easeTo({
        center,
        zoom: focus.zoom ?? (mobile() ? 13.1 : 12.95),
        offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
        duration,
      });
    }
    following.current = !!selected || !!track?.personal;
    if (selected || track?.personal)
      setLayers((prev) => ({
        ...prev,
        buses: true,
        traces: track?.personal ? true : prev.traces,
      }));
  }, [map, focus, net, track]);
  useEffect(() => {
    if (!map || !selectedBus || !following.current || map.isMoving()) return;
    if (overview.current && track) {
      const pad = padding();
      if (
        vehicles.some((b) => {
          const p = map.project(b.point);
          return (
            p.x < pad.left ||
            p.x > map.getContainer().clientWidth - pad.right ||
            p.y < pad.top ||
            p.y > map.getContainer().clientHeight - pad.bottom
          );
        })
      )
        fitTrip(map, track, vehicles, 650);
      return;
    }
    const pad = padding();
    map.easeTo({
      center: selectedBus.point,
      offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
      duration: 450,
    });
  }, [map, fixKey, track]);
  function pos(p: Point) {
    const q = map!.project(p);
    return { left: q.x, top: q.y };
  }
  const occupied: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }[] = [];
  if (map && stop) {
    const p = pos(stop.point);
    occupied.push({
      left: p.left - 56,
      right: p.left + 56,
      top: p.top - 86,
      bottom: p.top + 4,
    });
  }
  const compact = mobile();
  const cars = detail ? buses.filter((b) => b.line === detail.line) : buses;
  const traffic =
    "https://www.google.com/maps/@?api=1&map_action=map&layer=traffic&center=" +
    (map?.getCenter().lat || CENTER[1]) +
    "," +
    (map?.getCenter().lng || CENTER[0]) +
    "&zoom=" +
    Math.round(zoom);
  return (
    <>
      <div className="map" ref={node} />
      {!map && !error && <div className="mapWait">{w.loading}</div>}
      {error && <div className="mapError">{w.noMap}</div>}
      <div className="markers">
        {map &&
          layers.buses &&
          [...cars]
            .sort(
              (a, b) =>
                Number(b.id === selected) - Number(a.id === selected) ||
                Number(highlights.has(b.id)) - Number(highlights.has(a.id)) ||
                a.id.localeCompare(b.id),
            )
            .map((b) => {
              const at = pos(
                b.id === selected && movingPoint ? movingPoint : b.point,
              );
              if (
                at.left < -50 ||
                at.top < -40 ||
                at.left > innerWidth + 50 ||
                at.top > innerHeight + 40
              )
                return null;
              const l = lines.get(b.line);
              const number = l?.no || "?";
              const muted =
                !!(selected || track?.personal || highlights.size) &&
                b.id !== selected &&
                !highlights.has(b.id);
              // On a phone, a personal trip shows only its own buses.
              if (muted && compact && (track?.personal || highlights.size))
                return null;
              const color = muted
                ? "#909989"
                : b.id === selected || highlights.has(b.id)
                  ? "#d74a18"
                  : l?.color || "#455a4f";
              const halfWidth = (compact ? 21 : 24) + (number.length - 1) * 4;
              const halfHeight = compact ? 13.5 : 15;
              // Keep the label horizontal. Position the pointer just outside the rounded badge.
              const angle = (b.bearing ?? 0) - map.getBearing();
              const radians = (angle * Math.PI) / 180;
              const radius =
                b.bearing == null
                  ? 0
                  : halfHeight +
                    6 +
                    (halfWidth - halfHeight) * Math.sin(radians) ** 2;
              const dx = radius * Math.sin(radians);
              const dy = -radius * Math.cos(radians);
              const gap = zoom > 15 ? 1 : 3;
              const box = {
                left: at.left + Math.min(-halfWidth, dx - 9) - gap,
                right: at.left + Math.max(halfWidth, dx + 9) + gap,
                top: at.top + Math.min(-halfHeight, dy - 9) - gap,
                bottom: at.top + Math.max(halfHeight, dy + 9) + gap,
              };
              if (
                b.id !== selected &&
                occupied.some(
                  (p) =>
                    p.left < box.right &&
                    p.right > box.left &&
                    p.top < box.bottom &&
                    p.bottom > box.top,
                )
              )
                return null;
              occupied.push(box);
              const label = [
                w.bus + " " + b.id,
                b.to && w.heading + " " + b.to,
                bearingLabel(b.bearing, w),
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  key={b.id}
                  title={label}
                  aria-label={number + " · " + label}
                  className={
                    "vehicle " +
                    (b.id === selected
                      ? "chosen"
                      : highlights.has(b.id)
                        ? "highlight"
                        : muted
                          ? "mutedBus"
                          : "")
                  }
                  style={{ ...at, background: color, width: halfWidth * 2 }}
                  onClick={() => onBus(b)}
                >
                  {b.bearing != null && (
                    <svg
                      aria-hidden="true"
                      className="bearing"
                      viewBox="0 0 20 20"
                      style={{
                        transform: `translate(-50%, -50%) rotate(${angle}deg) translateY(-${radius}px)`,
                      }}
                    >
                      <path
                        d="M10 1.8 L18.2 17.5 L10 14 L1.8 17.5 Z"
                        fill={color}
                        stroke="white"
                        strokeWidth="2"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                  <BusFront size={16} strokeWidth={2.5} />
                  {number}
                </button>
              );
            })}
        {map &&
          track &&
          [track.origin, track.destination].map((s, i) => {
            const at = pos(s.point);
            const other = pos(i ? track.origin.point : track.destination.point);
            const car = movingPoint && pos(movingPoint);
            const nearby =
              car &&
              Math.abs(car.left - at.left) < 56 &&
              Math.abs(car.top - at.top) < 58;
            const below = nearby ? car.top < at.top : at.top > other.top;
            return (
              <button
                key={i + "-" + s.seq}
                className={
                  "routePin " +
                  (i ? "finish" : "start") +
                  (below ? " below" : "") +
                  (nearby ? " nearBus" : "")
                }
                style={at}
                onClick={() => onStop(s.id)}
                title={net.stops.find((x) => x.id === s.id)?.name}
              >
                <span>
                  {track.personal
                    ? i
                      ? w.alighting
                      : w.boarding
                    : i
                      ? w.to
                      : w.from}
                </span>
              </button>
            );
          })}
        {map && user && (
          <div className="userPin" style={pos(user)} title={w.here} />
        )}
        {map && stop && (
          <button
            className="pin"
            style={pos(stop.point)}
            onClick={() => onStop(stop.id)}
          >
            <span className="pinText">{stop.name}</span>
            <span className="drop">
              {stop.name.includes("Stazione") ? (
                <TrainFront size={21} />
              ) : (
                <BusFront size={21} />
              )}
            </span>
          </button>
        )}
      </div>
      <div className="tools top">
        <button
          className={"mapButton " + (menu ? "blue" : "")}
          title={w.layers}
          aria-label={w.layers}
          onClick={() => setMenu(!menu)}
        >
          <Layers3 size={21} />
        </button>
        {menu && (
          <div className="layerMenu pop">
            {(["buses", "stops", "traces"] as const).map((key) => (
              <button
                key={key}
                onClick={() => setLayers((v) => ({ ...v, [key]: !v[key] }))}
              >
                {key === "traces" && detail ? w.selected : w[key]}
                {layers[key] && <Check size={17} />}
              </button>
            ))}
            <small>{w.other}</small>
            <a href={traffic} target="_blank" rel="noreferrer">
              {w.traffic}
              <ArrowUpRight size={16} />
            </a>
          </div>
        )}
      </div>
      <div className="tools lower">
        <button
          className="mapButton home"
          aria-label={w.reset}
          title={w.reset}
          onClick={home}
        >
          <House size={19} />
        </button>
        <button
          className="mapButton blue"
          aria-label={w.locate}
          title={w.locate}
          onClick={locate}
        >
          <LocateFixed size={22} />
        </button>
        <div className="zoom">
          <button
            title={w.plus}
            aria-label={w.plus}
            onClick={() => map?.zoomIn()}
          >
            <Plus size={21} />
          </button>
          <button
            title={w.minus}
            aria-label={w.minus}
            onClick={() => map?.zoomOut()}
          >
            <Minus size={21} />
          </button>
        </div>
      </div>
      <div className="credits">
        <a href="https://busone.app" target="_blank" rel="noreferrer">
          BusOne
        </a>{" "}
        ·{" "}
        <a href="https://www.setaweb.it" target="_blank" rel="noreferrer">
          SETA
        </a>{" "}
        /{" "}
        <a href="https://www.cciss.it" target="_blank" rel="noreferrer">
          NAP
        </a>{" "}
        ·{" "}
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        ©{" "}
        <a href="https://openmaptiles.org" target="_blank" rel="noreferrer">
          OpenMapTiles
        </a>{" "}
        ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          OpenStreetMap
        </a>
      </div>
    </>
  );
}
