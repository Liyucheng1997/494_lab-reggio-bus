import { ImageResponse } from "next/og";
import { gps, timetable, updates } from "@/lib/source";
import { commute, WAYS, type Ride, type Way } from "@/lib/commute";
import { day } from "@/lib/realtime";
import { clock } from "@/lib/types";
import type { GTFS } from "@/lib/gtfs";
import { manrope600, manrope800, notoSC } from "./fonts";

// The next commute buses as a PNG card, for a home screen widget (KWGT).
// ?way=work or ?way=home fixes the direction. Without it: to work before 13:00, then home.
// Colors follow app/styles.css. New Chinese characters must be added to fonts.ts (see README).
export const dynamic = "force-dynamic";

const C = {
  paper: "#fffdf6",
  sand: "#f4efe2",
  ink: "#103e36",
  muted: "#607169",
  orange: "#d84a18",
  live: "#0b7754",
};

const plate = (no: string, color: string, size: number) => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: size * 1.12,
      height: size,
      borderRadius: size * 0.28,
      background: color,
      color: "#fff",
      fontSize: size * 0.56,
      fontWeight: 800,
    }}
  >
    {no}
  </div>
);
const state = (x: Ride) =>
  x.delay == null
    ? "计划"
    : x.delay >= 60
      ? `晚 ${Math.round(x.delay / 60)} 分`
      : "准点";

function card(
  way: Way,
  now: number,
  db: GTFS | undefined,
  trips: Ride[] | undefined,
) {
  const { name, from, to } = WAYS[way],
    first = trips?.[0];
  const badge = (line: string, size: number) => {
    const l = db?.network.lines.find((l) => l.id === line);
    return plate(l?.no ?? line, l?.color ?? C.ink, size);
  };
  const stop = (id: string) => db?.groups.get(id)?.name ?? "";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        padding: "38px 44px",
        background: C.paper,
        borderRadius: 64,
        color: C.ink,
        fontFamily: "Manrope, SC",
        fontWeight: 600,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 30,
          color: C.muted,
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <div
            style={{
              display: "flex",
              fontSize: 42,
              fontWeight: 800,
              color: C.ink,
              marginRight: 24,
            }}
          >
            {name}
          </div>
          {db ? `${stop(from)} → ${stop(to)}` : ""}
        </div>
        <div style={{ display: "flex" }}>{`${clock(now)} 更新`}</div>
      </div>
      {!first ? (
        <div
          style={{
            display: "flex",
            flex: 1,
            alignItems: "center",
            fontSize: 60,
            fontWeight: 800,
          }}
        >
          {trips ? "暂无车次" : "数据没连上"}
        </div>
      ) : (
        <div style={{ display: "flex", flex: 1, marginTop: 28 }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              width: 540,
            }}
          >
            <div style={{ display: "flex", alignItems: "center" }}>
              {badge(first.line, 92)}
              <div
                style={{
                  display: "flex",
                  marginLeft: 26,
                  fontSize: 118,
                  lineHeight: 1,
                  fontWeight: 800,
                  letterSpacing: -5,
                  color: C.orange,
                }}
              >
                {clock(first.time)}
              </div>
            </div>
            <div
              style={{ display: "flex", fontSize: 32 }}
            >{`${day(first.time) === day(now) ? "" : "明天 · "}${clock(first.until)} 到 · ${state(first)}`}</div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                height: 92,
                justifyContent: "flex-end",
              }}
            >
              <div
                style={{
                  display: "flex",
                  fontSize: 36,
                  fontWeight: 800,
                  color: first.left ? C.live : C.muted,
                }}
              >
                {first.left
                  ? first.left === 1
                    ? "车下一站到"
                    : `车还有 ${first.left} 站`
                  : "暂无车辆位置"}
              </div>
              {first.next ? (
                <div
                  style={{
                    display: "block",
                    width: 520,
                    fontSize: 28,
                    color: C.muted,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {first.next}
                </div>
              ) : null}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              justifyContent: "space-around",
              background: C.sand,
              borderRadius: 36,
              padding: "14px 28px",
            }}
          >
            {trips!.slice(1, 4).map((x) => (
              <div
                key={x.date + x.trip}
                style={{ display: "flex", alignItems: "center" }}
              >
                {badge(x.line, 58)}
                <div
                  style={{
                    display: "flex",
                    marginLeft: 20,
                    fontSize: 42,
                    fontWeight: 800,
                  }}
                >
                  {clock(x.time)}
                </div>
                <div
                  style={{
                    display: "flex",
                    marginLeft: "auto",
                    fontSize: 28,
                    color: x.left ? C.live : C.muted,
                  }}
                >
                  {x.left
                    ? `${x.left} 站`
                    : day(x.time) === day(now)
                      ? ""
                      : "明天"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const font = (name: string, data: string, weight: 600 | 800) => ({
  name,
  data: Buffer.from(data, "base64"),
  weight,
  style: "normal" as const,
});
const fonts = [
  font("Manrope", manrope600, 600),
  font("Manrope", manrope800, 800),
  font("SC", notoSC, 600),
  font("SC", notoSC, 800),
];

const seen: Parameters<typeof commute>[5] = new Map();
// Each direction is drawn at most once in 20 seconds.
const made = new Map<Way, { at: number; png: Promise<ArrayBuffer> }>();
async function draw(way: Way, now: number) {
  const db = await timetable();
  const rides = db && commute(db, await gps(), await updates(), way, now, seen);
  return new ImageResponse(card(way, now, db, rides), {
    width: 1200,
    height: 560,
    fonts,
  }).arrayBuffer();
}

export async function GET(request: Request) {
  const asked = new URL(request.url).searchParams.get("way");
  const now = Math.floor(Date.now() / 1000);
  const way: Way =
    asked === "work" || asked === "home"
      ? asked
      : +clock(now).slice(0, 2) < 13
        ? "work"
        : "home";
  let card = made.get(way);
  if (!card || now - card.at > 20) {
    card = { at: now, png: draw(way, now) };
    made.set(way, card);
    card.png.catch(() => made.delete(way));
  }
  return new Response(await card.png, {
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
  });
}
