import { type ReactNode, useEffect, useRef, useState } from "react";

import { AuctionCanvas, type Pick } from "./AuctionCanvas";
import { type Sides, type Spot, spotOf, type WallSlot } from "./wall";
import "../css/Board.css";

export type BoardEntry = {
  key: string;
  name: string;
  seed: number;
  region: string;
  logo: string;
  status: "live" | "available" | "sold";
  owner?: string;
  price?: number;
  search: string;
};
export type BoardPlayer = {
  name: string;
  balance: number;
  teams: { name: string; seed: number; logo: string; price?: number }[];
};

type Props = {
  still: boolean;
  code: string;
  lot: number;
  lots: number;
  status: "live" | "paused" | "done";
  /** Set for the host only: pauses the clock for everyone. */
  onPause?: () => void;
  hostMessage?: string;
  players: BoardPlayer[];
  you: string;
  expanded: string | null;
  onTogglePlayer: (name: string) => void;
  /** The region of the team on the block, which the light and the team list follow. */
  liveRegion?: string;
  bidder: string;
  /** Your purse and the starting budget, or null when watching: shown as the camera's battery. */
  purse: { left: number; budget: number } | null;
  entries: BoardEntry[];
  sides?: Sides;
  regions?: Record<string, WallSlot[]>;
  /** The bid overlay, drawn by the page; the board shows it smaller. */
  bidPanel: ReactNode;
  /** Open on the championship, then walk to the live region: the auction has just begun. */
  intro?: boolean;
};

// How long the light holds on the championship before walking to the first region.
const INTRO_MS = 1600;

const money = (n?: number) => `$${Math.max(0, Math.round(n ?? 0))}`;

/** The auction: rails and a top bar over the bracket wall, with the bid overlay at the bottom. */
export function Board(props: Props) {
  const walk = Boolean(props.sides && props.regions);
  const [at, setSpot] = useState<Spot>(() =>
    spotOf(props.sides, props.liveRegion),
  );
  const [intro, setIntro] = useState(Boolean(props.intro && walk));
  useEffect(() => {
    if (!intro) return;
    const t = window.setTimeout(() => setIntro(false), INTRO_MS);
    return () => window.clearTimeout(t);
  }, [intro]);
  // Any move of the light ends the intro.
  const setAt = (s: Spot | ((a: Spot) => Spot)) => {
    setIntro(false);
    setSpot(s);
  };
  const [pick, setPick] = useState<Pick>();

  useEffect(() => {
    if (!walk) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const move: Record<string, Partial<Spot>> = {
        ArrowLeft: { side: 0 },
        ArrowRight: { side: 1 },
        ArrowUp: { half: 0 },
        ArrowDown: { half: 1 },
      };
      const m = move[e.key];
      if (!m) return;
      e.preventDefault();
      setAt((a) => ({ ...a, ...m }));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [walk]);

  // If a region name has focus, focus follows the light.
  useEffect(() => {
    if (document.activeElement?.classList.contains("bd-regions__tab"))
      document
        .querySelector<HTMLElement>(`[data-spot="${at.side}${at.half}"]`)
        ?.focus();
  }, [at]);

  return (
    <div className="bd-board">
      <div className="bd-feed" aria-hidden="true" />
      <AuctionCanvas
        still={props.still}
        sides={props.sides}
        regions={props.regions}
        at={at}
        center={intro}
        pick={pick}
      />
      <TopBar {...props} at={at} onSpot={setAt} />
      <Players {...props} />
      <main className="bd-board__center">
        {props.onPause ? <HostMenu {...props} /> : null}
        {props.bidPanel}
      </main>
      <Teams
        {...props}
        onPick={(e) => {
          if (!walk) return;
          setAt(spotOf(props.sides, e.region));
          setPick({ region: e.region, seed: e.seed, id: Date.now() });
        }}
      />
    </div>
  );
}

function TopBar(props: Props & { at: Spot; onSpot: (s: Spot) => void }) {
  const label = { live: "LIVE", paused: "PAUSED", done: "DONE" }[props.status];
  return (
    <header className="bd-board__top">
      <div className="bd-board__top-left">
        <div className="bd-board__brand" aria-label="Bracket Bloodbath">
          <span>BRACKET</span>
          <span>BLOODBATH</span>
        </div>
        <div className="bd-tape">
          <span className="bd-tape__tag">
            {props.code ? `${props.code} · ` : ""}LOT
          </span>
          <span className="bd-tape__value">
            {props.lot}/{props.lots}
          </span>
        </div>
      </div>

      {props.sides ? (
        <nav className="bd-regions" aria-label="Regions">
          <div className="bd-regions__grid">
            {props.sides.map((pair, side) =>
              pair.map((name, half) => {
                const on = props.at.side === side && props.at.half === half;
                return (
                  <button
                    key={name}
                    type="button"
                    className={`bd-regions__tab${on ? " is-on" : ""}`}
                    style={{ gridColumn: side + 1, gridRow: half + 1 }}
                    aria-pressed={on}
                    data-spot={`${side}${half}`}
                    onClick={() => props.onSpot({ side, half })}
                  >
                    {name.toUpperCase()}
                  </button>
                );
              }),
            )}
          </div>
        </nav>
      ) : (
        <span />
      )}

      <div className="bd-board__top-right">
        {props.purse ? <Battery {...props.purse} /> : null}
        <div className={`bd-tape bd-tape--status is-${props.status}`}>
          <span className="bd-tape__dot" aria-hidden="true" />
          <span className="bd-tape__tag">{label}</span>
        </div>
      </div>
    </header>
  );
}

/** Your purse as a camcorder battery: five cells, red and blinking on the last one. */
function Battery({ left, budget }: { left: number; budget: number }) {
  const cells =
    left <= 0 ? 0 : Math.max(1, Math.ceil((left / Math.max(1, budget)) * 5));
  return (
    <div
      className={`bd-battery${cells <= 1 ? " is-low" : ""}`}
      title={`Your purse: $${left} of $${budget}`}
      aria-label={`Your purse: $${left} of $${budget}`}
    >
      <span className="bd-battery__icon" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} className={i < cells ? "is-full" : undefined} />
        ))}
      </span>
      <span className="bd-tape__value" aria-hidden="true">
        ${left}
      </span>
    </div>
  );
}

/** The host's settings, behind one button: pause for now, more later. */
function HostMenu(props: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>(".bd-menu__item")?.focus();
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [
        ...(box.current?.querySelectorAll<HTMLButtonElement>(
          ".bd-menu__item",
        ) ?? []),
      ];
      if (!items.length) return;
      e.preventDefault();
      e.stopPropagation();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "ArrowDown" ? i + 1 : i - 1;
      items[(next + items.length) % items.length].focus();
    };
    document.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);

  return (
    <div className="bd-host" ref={box}>
      <button
        type="button"
        className={`bd-tape bd-host__button bd-glint${open ? " is-on" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="bd-tape__tag">HOST</span>
        <span className="bd-host__caret" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open ? (
        <div className="bd-menu" role="menu" aria-label="Host settings">
          <p className="bd-menu__title">HOST SETTINGS</p>
          <button
            type="button"
            role="menuitem"
            className="bd-menu__item bd-glint"
            disabled={props.status === "done"}
            onClick={() => props.onPause?.()}
          >
            <span>
              {props.status === "paused" ? "RESUME AUCTION" : "PAUSE AUCTION"}
            </span>
            <small>STOPS THE CLOCK FOR EVERYONE</small>
          </button>
          {props.hostMessage ? (
            <p className="bd-menu__note" role="alert">
              {props.hostMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Players(props: Props) {
  const cards = useRef(new Map<string, HTMLDivElement>());
  // Keep the high bidder's card in view when the list is longer than the rail.
  useEffect(() => {
    if (props.bidder)
      cards.current.get(props.bidder)?.scrollIntoView({ block: "nearest" });
  }, [props.bidder]);
  return (
    <aside className="bd-rail bd-rail--players" aria-label="Players">
      <h2 className="bd-rail__title">
        PLAYERS <span className="bd-rail__count">{props.players.length}</span>
      </h2>
      <div className="bd-rail__body">
        {props.players.map((p) => {
          const open = props.expanded === p.name;
          const lead = props.bidder !== "" && props.bidder === p.name;
          const self = props.you !== "" && props.you === p.name;
          return (
            <div
              key={p.name}
              ref={(el) => {
                if (el) cards.current.set(p.name, el);
                else cards.current.delete(p.name);
              }}
              className={`bd-card${lead ? " is-lead" : ""}${self ? " is-self" : ""}`}
            >
              <button
                type="button"
                className="bd-card__head bd-glint"
                title={p.name}
                aria-expanded={open}
                onClick={() => props.onTogglePlayer(p.name)}
              >
                <span className="bd-card__name">{p.name.toUpperCase()}</span>
                <span
                  className={`bd-card__money${p.balance < 25 ? " is-low" : ""}`}
                >
                  {money(p.balance)}
                </span>
                <span className="bd-card__tags">
                  <span>
                    {p.teams.length} {p.teams.length === 1 ? "TEAM" : "TEAMS"}
                  </span>
                  {self ? <span className="bd-flag">YOU</span> : null}
                  {lead ? (
                    <span className="bd-flag bd-flag--red">HIGH BID</span>
                  ) : null}
                </span>
              </button>
              {open && p.teams.length === 0 ? (
                <p className="bd-card__empty">NO TEAMS YET</p>
              ) : open ? (
                <ul className="bd-card__teams">
                  {p.teams.map((t, i) => (
                    <li key={`${t.name}${i}`}>
                      {t.logo ? (
                        <img src={t.logo} alt="" loading="lazy" />
                      ) : (
                        <span className="bd-card__nologo" />
                      )}
                      <span className="bd-card__team">
                        {t.name.toUpperCase()}
                      </span>
                      <span className="bd-card__price">{money(t.price)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

type View = "all" | "available" | "region";

function Teams(props: Props & { onPick: (e: BoardEntry) => void }) {
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(props.liveRegion ?? null);
  useEffect(() => {
    if (props.liveRegion) setOpen(props.liveRegion);
  }, [props.liveRegion]);
  const live = useRef<HTMLLIElement>(null);
  const liveKey = props.entries.find((e) => e.status === "live")?.key;
  useEffect(() => {
    live.current?.scrollIntoView({ block: "nearest" });
  }, [liveKey, view]);

  const sold = props.entries.filter((e) => e.status === "sold").length;
  const counts: Record<View, number | null> = {
    all: props.entries.length,
    available: props.entries.length - sold,
    region: null,
  };
  // Regions in the wall's order when it is known, else as the teams list them.
  const order = [
    ...new Set([
      ...(props.sides?.flat() ?? []),
      ...props.entries.map((e) => e.region),
    ]),
  ].filter((r) => props.entries.some((e) => e.region === r));
  const q = query.trim().toLowerCase();
  const shown = props.entries
    .filter(
      (e) =>
        (view !== "available" || e.status !== "sold") &&
        (!q || e.search.includes(q)),
    )
    .sort(
      (a, b) =>
        a.seed - b.seed || order.indexOf(a.region) - order.indexOf(b.region),
    );
  const row = (e: BoardEntry, className?: string) => (
    <li
      key={e.key}
      ref={e.status === "live" ? live : undefined}
      className={className}
    >
      <button
        type="button"
        className={`bd-team is-${e.status}`}
        onClick={() => props.onPick(e)}
      >
        <span className="bd-team__seed">{String(e.seed).padStart(2, "0")}</span>
        {e.logo ? (
          <img src={e.logo} alt="" loading="lazy" />
        ) : (
          <span className="bd-team__nologo" />
        )}
        <span className="bd-team__name">{e.name.toUpperCase()}</span>
        <span className="bd-team__state">
          {e.status === "live" ? (
            "LIVE"
          ) : e.status === "sold" ? (
            <>
              <span className="bd-team__owner">
                {(e.owner ?? "").toUpperCase()}
              </span>
              <b>{money(e.price)}</b>
            </>
          ) : null}
        </span>
      </button>
    </li>
  );
  return (
    <aside className="bd-rail" aria-label="Teams">
      <h2 className="bd-rail__title">
        TEAMS <span className="bd-rail__count">{props.entries.length}</span>
      </h2>
      <input
        className="bd-field"
        type="search"
        placeholder="TEAM, OWNER, SEED"
        aria-label="Search teams"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="bd-filters" role="tablist" aria-label="Show">
        {(["all", "available", "region"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            className={`bd-filters__tab${view === v ? " is-on" : ""}`}
            onClick={() => setView(v)}
          >
            {v === "available" ? "OPEN" : v.toUpperCase()}
            {counts[v] === null ? null : <span>{counts[v]}</span>}
          </button>
        ))}
      </div>
      <div className="bd-rail__body">
        {view === "region" ? (
          order.map((r) => {
            const rows = shown.filter((e) => e.region === r);
            const expanded = q ? rows.length > 0 : open === r;
            return (
              <section key={r} className="bd-group">
                <button
                  type="button"
                  className="bd-group__head"
                  aria-expanded={expanded}
                  onClick={() => setOpen((o) => (o === r ? null : r))}
                >
                  <span>{r.toUpperCase()}</span>
                  <span className="bd-group__count">{rows.length}</span>
                  <span className="bd-group__sign" aria-hidden="true">
                    {expanded ? "−" : "+"}
                  </span>
                </button>
                {expanded ? (
                  <ul className="bd-teams bd-group__rows">
                    {rows.map((e) => row(e))}
                  </ul>
                ) : null}
              </section>
            );
          })
        ) : (
          <ul className="bd-teams">
            {shown.map((e, i) =>
              row(
                e,
                i > 0 && shown[i - 1].seed !== e.seed ? "is-break" : undefined,
              ),
            )}
          </ul>
        )}
      </div>
    </aside>
  );
}
