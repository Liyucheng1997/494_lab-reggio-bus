import { useEffect, useState } from "react";
import {
  ArrowDownUp,
  ArrowUpRight,
  ChevronRight,
  MapPin,
  BookmarkPlus,
  Trash2,
  ChevronLeft,
} from "lucide-react";
import {
  type Journey,
  type Stop,
  type Line,
  type Plan,
  maps,
  clock,
} from "@/lib/types";
import type { Labels } from "@/lib/lang";

export function Badge({ line }: { line?: Line }) {
  return (
    <span className="badge" style={{ background: line?.color }}>
      {line?.no || "?"}
    </span>
  );
}
export function matches(stop: Stop, query: string) {
  const key = query.trim().toLowerCase();
  return (
    stop.name.toLowerCase().includes(key) ||
    stop.platforms.some((p) => p.toLowerCase().includes(key))
  );
}
function Picker({
  label,
  value,
  choose,
  stops,
  w,
}: {
  label: string;
  value?: Stop;
  choose: (s?: Stop) => void;
  stops: Stop[];
  w: Labels;
}) {
  const [typing, setTyping] = useState(false),
    [query, setQuery] = useState("");
  return (
    <div className="picker">
      <label>
        {label}
        <input
          placeholder={w.choose}
          value={typing ? query : value?.name || ""}
          onFocus={() => {
            setTyping(true);
            setQuery("");
          }}
          onBlur={() => setTyping(false)}
          onChange={(e) => {
            setQuery(e.target.value);
            choose();
          }}
        />
      </label>
      {typing && (
        <div className="pop">
          {stops
            .filter((s) => matches(s, query))
            .slice(0, 20)
            .map((s) => (
              <button
                key={s.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  choose(s);
                  setTyping(false);
                  (document.activeElement as HTMLElement)?.blur();
                }}
              >
                <MapPin size={15} />
                {s.name} <small>{s.id}</small>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
export default function Planner({
  start,
  stops,
  lines,
  w,
  onLine,
  draft,
  onEdit,
  onSave,
  onDelete,
  onBack,
}: {
  start: Stop;
  stops: Map<string, Stop>;
  lines: Map<string, Line>;
  w: Labels;
  onLine: (leg: Plan[number]) => void;
  draft?: Journey;
  onEdit: (draft: Journey) => void;
  onSave: (journey: Journey) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
}) {
  const [a, from] = useState<Stop | undefined>(
      draft ? stops.get(draft.from) : start,
    ),
    [b, to] = useState<Stop | undefined>(
      draft ? stops.get(draft.to) : undefined,
    );
  const [directOnly, setDirectOnly] = useState(false);
  const [name, setName] = useState(draft?.name || "");
  const [plans, setPlans] = useState<Plan[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const all = [...stops.values()].sort(
    (s, t) => t.lines.length - s.lines.length,
  );
  useEffect(() => {
    setPlans(undefined);
    setError(false);
  }, [a, b]);
  const visiblePlans = plans?.filter((p) => !directOnly || p.length === 1);
  async function search() {
    if (!a || !b) return;
    setBusy(true);
    setError(false);
    try {
      const r = await fetch(
        "/api/plan?" + new URLSearchParams({ from: a.id, to: b.id }),
      );
      if (!r.ok) throw Error();
      setPlans(await r.json());
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={draft ? "planner editing" : "planner"}>
      {draft && (
        <button className="back" onClick={onBack}>
          <ChevronLeft size={17} />
          {w.back}
        </button>
      )}
      {draft ? (
        <h2>{draft.id ? w.editJourney : w.newJourney}</h2>
      ) : (
        <div className="planSky">
          <div className="cityTitle">
            <small>REGGIO EMILIA</small>
            <h2>{w.plan}</h2>
          </div>
        </div>
      )}
      {draft && (
        <>
          <label className="journeyName">
            {w.nameJourney}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={32}
              placeholder={w.goHome + " / " + w.work}
            />
          </label>
          <div className="presets">
            {[w.goHome, w.work].map((s) => (
              <button key={s} onClick={() => setName(s)}>
                {s}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="planTicket">
        <fieldset disabled={busy}>
          <Picker label={w.from} value={a} choose={from} stops={all} w={w} />
          <button
            className="swap"
            title={w.swap}
            onClick={() => {
              from(b);
              to(a);
            }}
          >
            <ArrowDownUp size={18} />
          </button>
          <Picker label={w.to} value={b} choose={to} stops={all} w={w} />
        </fieldset>
        <div className="planPrefs">
          <p className="muted">{w.hint}</p>
          {!draft && (
            <label>
              <input
                type="checkbox"
                checked={directOnly}
                onChange={(e) => setDirectOnly(e.target.checked)}
              />
              {w.directOnly}
            </label>
          )}
        </div>
      </div>
      {draft ? (
        <>
          <button
            className="primary"
            disabled={!a || !b || a.id === b.id || !name.trim()}
            onClick={() => {
              if (a && b)
                onSave({ ...draft, from: a.id, to: b.id, name: name.trim() });
            }}
          >
            <BookmarkPlus size={17} />
            {w.saveJourney}
          </button>
          {draft.id && (
            <button
              className="textBtn deleteJourney"
              onClick={() => {
                if (window.confirm(w.confirmDelete)) onDelete(draft.id);
              }}
            >
              <Trash2 size={16} />
              {w.deleteJourney}
            </button>
          )}
        </>
      ) : (
        <>
          <button
            className="primary"
            disabled={!a || !b || a.id === b.id || busy}
            onClick={search}
          >
            {busy ? w.loading : w.go}
          </button>
          {error && <p>{w.error}</p>}
          {visiblePlans?.length === 0 && (
            <p className="empty">{plans?.length ? w.busy : w.noPlan}</p>
          )}
          {visiblePlans?.map((plan, i) => (
            <div className="plan" key={i}>
              <strong>
                {clock(plan[0].time)} → {clock(plan.at(-1)!.until)}
              </strong>{" "}
              · {plan.length === 1 ? w.direct : w.transfer + " × 1"}
              {" · "}
              {Math.ceil((plan.at(-1)!.until - plan[0].time) / 60)} {w.min}
              {plan.map((l, index) => (
                <button
                  key={l.trip}
                  className="listItem"
                  onClick={() => onLine(l)}
                >
                  <Badge line={lines.get(l.line)} />
                  <span className="grow">
                    {index > 0 && (
                      <small className="transferWait">
                        {w.transfer} ·{" "}
                        {Math.floor((l.time - plan[index - 1].until) / 60)}{" "}
                        {w.min}
                      </small>
                    )}
                    {stops.get(l.from)?.name} → {stops.get(l.end)?.name}
                    <small>
                      {clock(l.time)} ·{" "}
                      {l.delay == null ? w.scheduled : w.predicted} ·{" "}
                      {l.platform}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          ))}
          {a && b && a.id !== b.id && (
            <button
              className="textBtn"
              onClick={() => onEdit({ id: "", name: "", from: a.id, to: b.id })}
            >
              <BookmarkPlus size={16} />
              {w.saveJourney}
            </button>
          )}
          {b && (
            <a
              className="textBtn"
              target="_blank"
              rel="noreferrer"
              href={maps(b.point, "transit", a?.point)}
            >
              {w.external}
              <ArrowUpRight size={16} />
            </a>
          )}
        </>
      )}
    </div>
  );
}
