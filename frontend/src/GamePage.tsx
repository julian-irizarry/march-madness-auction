import { auctionStats } from "./auction/stats";
import { Finale } from "./auction/Finale";
import { useEffect, useMemo, useState } from "react";

import AuctionBiddingPanel from "./AuctionBiddingPanel";
import { Board, type BoardEntry } from "./auction/Board";
import type { Sides, WallSlot } from "./auction/wall";
import { describeOutcome } from "./game/messages";
import {
  allTeams as listTeams,
  logoUrl,
  lotTeam,
  playerInfos as buildPlayers,
  remainingTeams as upcomingTeams,
  teamNames,
} from "./game/teams";
import { type GameState, type UseGame } from "./game/useGame";
import { useReducedMotion } from "./home/hooks";
import { pairRegions, SEED_ORDER } from "./standings/model";
import { type TeamInfo, normalizeTeamKey } from "./Utils";

import "./css/App.css";
import "./css/Fonts.css";

const EMPTY_TEAM: TeamInfo = {
  shortName: "",
  urlName: "",
  seed: -1,
  region: "",
};

type Owner = { name: string; price?: number; team: TeamInfo };

/** One row of the team list, sold rows carrying their owner and price. */
function entryOf(
  t: TeamInfo,
  status: BoardEntry["status"],
  own?: Owner,
): BoardEntry {
  const name = t.shortName.toUpperCase();
  return {
    key: normalizeTeamKey(t),
    name,
    seed: t.seed,
    region: t.region,
    logo: logoUrl(t.urlName),
    status,
    owner: own?.name,
    price: own?.price,
    search: [name, t.region, own?.name ?? "", `#${t.seed}`]
      .join(" ")
      .toLowerCase(),
  };
}

interface GamePageProps {
  game: UseGame;
  state: GameState;
  /** The countdown just ended here: open on the championship first. */
  intro?: boolean;
  /** The auction just ended here: play the ending, then this. */
  onFinaleDone?: () => void;
}

/** The auction: the bracket chalked on a wall behind an on-air overlay. */
function GamePage({ game, state, intro, onFinaleDone }: GamePageProps) {
  const finale = Boolean(onFinaleDone);
  const still = useReducedMotion();
  const g = state.game;
  const { field } = state;
  const auction = g.phase.phase === "auction" ? g.phase : null;
  const you = state.you;
  const playerName = you !== null ? (g.players[you]?.name ?? "") : "";
  const isHost = you !== null && you === g.host;
  const paused = auction?.paused ?? null;

  const names = useMemo(() => teamNames(game.matches), [game.matches]);
  const allTeams = useMemo(() => listTeams(field, names), [field, names]);
  const playerInfos = useMemo(
    () =>
      buildPlayers(g, field, names, state.code, game.matches, state.standings),
    [g, field, names, state.code, game.matches, state.standings],
  );
  const remaining = useMemo(
    () => upcomingTeams(g, field, names),
    [g, field, names],
  );
  const lotOnBlock =
    auction && auction.lot.state !== "between"
      ? g.lots.find((l) => l.id === auction.order[auction.index])
      : undefined;
  // A line of the bracket, or a seed bundle ("bundle:16") covering that seed in every region.
  const team = useMemo(
    () => (lotOnBlock ? lotTeam(lotOnBlock, field, names) : EMPTY_TEAM),
    [lotOnBlock, field, names],
  );
  const liveKey = team.shortName ? normalizeTeamKey(team) : "";
  const stats = useMemo(() => auctionStats(g, field, names), [g, field, names]);
  const high = auction?.lot.state === "bidding" ? auction.lot.high : null;
  const highBid = high?.amount ?? 0;
  const bidder = high ? (g.players[high.player]?.name ?? "") : "";

  // Deadlines are server timestamps; each browser counts down on its own, in the bid panel alone.
  const msLeft = () =>
    auction ? (paused ?? auction.lot.deadline - game.now()) : 0;

  const handleBid = async (amount: number) => {
    if (!auction) return null;
    const lot = auction.order[auction.index];
    return describeOutcome(await game.send({ cmd: "bid", lot, amount }));
  };
  const [hostMessage, setHostMessage] = useState("");
  const handlePauseToggle = async () => {
    const outcome = await game.send({
      cmd: paused === null ? "pause" : "resume",
    });
    setHostMessage(describeOutcome(outcome) ?? "");
  };

  const [expanded, setExpanded] = useState<string | null>(null);
  useEffect(() => {
    if (expanded && !playerInfos.has(expanded)) setExpanded(null);
  }, [expanded, playerInfos]);

  const isAuctionLive = Boolean(auction);
  const lots = auction?.order.length ?? g.lots.length;
  const lot = auction ? auction.index + 1 : lots;
  const balance = playerName ? playerInfos.get(playerName)?.balance || 0 : 0;
  const orderedPlayers = useMemo(
    () => Array.from(playerInfos.entries()),
    [playerInfos],
  );

  // Who owns each line, keyed like the teams; a bought bundle is keyed "bundle:<seed>".
  const owners = useMemo(() => {
    const m = new Map<string, Owner>();
    for (const [name, info] of playerInfos)
      for (const t of info.teams)
        m.set(normalizeTeamKey(t), { name, price: t.purchasePrice, team: t });
    return m;
  }, [playerInfos]);
  const ownerOf = (t: TeamInfo) =>
    owners.get(normalizeTeamKey(t)) ?? owners.get(`bundle:${t.seed}`);
  const isLive = (t: TeamInfo) =>
    liveKey !== "" &&
    (liveKey === normalizeTeamKey(t) || liveKey === `bundle:${t.seed}`);

  // Every line once: live, sold, or still to come.
  const entries = useMemo(() => {
    const upcoming = new Set(remaining.map((t) => normalizeTeamKey(t)));
    const rows: BoardEntry[] = [];
    for (const t of allTeams) {
      const own = ownerOf(t);
      if (isLive(t)) rows.push(entryOf(t, "live"));
      else if (own) rows.push(entryOf(t, "sold", own));
      else if (upcoming.has(normalizeTeamKey(t)))
        rows.push(entryOf(t, "available"));
    }
    return rows.sort((a, b) => a.seed - b.seed || a.name.localeCompare(b.name));
    // ownerOf and isLive read only owners and liveKey.
  }, [allTeams, owners, remaining, liveKey]);

  // The wall: each region's sixteen lines in bracket order, and which regions face each other.
  const { regions, sides } = useMemo(() => {
    const regionNames = Array.from(new Set(allTeams.map((t) => t.region)));
    const regions: Record<string, WallSlot[]> = {};
    for (const r of regionNames)
      regions[r] = SEED_ORDER.map((seed) => {
        const ts = allTeams.filter((t) => t.region === r && t.seed === seed);
        const own = ts.map(ownerOf).find(Boolean);
        return {
          seed,
          name: ts
            .map((t) => t.shortName)
            .join("/")
            .toUpperCase(),
          owner: own?.name ?? null,
          price: own?.price ?? null,
          mine: own !== undefined && own.name === playerName,
          live: ts.some(isLive),
          logo: ts.length === 1 ? logoUrl(ts[0].urlName) : "",
        };
      });
    const paired = pairRegions(
      regionNames,
      (id) => allTeams.find((t) => t.urlName === id)?.region,
      [...game.matches.values()],
    );
    const sides: Sides | undefined =
      paired[0].length === 2 && paired[1].length === 2
        ? [
            [paired[0][0], paired[0][1]],
            [paired[1][0], paired[1][1]],
          ]
        : undefined;
    return { regions, sides };
    // ownerOf and isLive read only owners and liveKey.
  }, [allTeams, owners, liveKey, playerName, game.matches]);

  return (
    <Board
      stats={stats}
      liveSeed={lotOnBlock ? team.seed : null}
      over={
        onFinaleDone ? (
          <Finale stats={stats} game={g} still={still} onDone={onFinaleDone} />
        ) : null
      }
      intro={intro}
      finale={finale}
      still={still}
      code={state.code}
      lot={lot}
      lots={lots}
      status={
        finale
          ? "done"
          : paused !== null
            ? "paused"
            : isAuctionLive
              ? "live"
              : "done"
      }
      onPause={
        isHost && isAuctionLive ? () => void handlePauseToggle() : undefined
      }
      hostMessage={hostMessage}
      players={orderedPlayers.map(([name, info]) => ({
        name,
        balance: info.balance,
        teams: info.teams.map((t) => ({
          name: t.shortName,
          seed: t.seed,
          logo: logoUrl(t.urlName),
          price: t.purchasePrice,
        })),
      }))}
      you={playerName}
      expanded={expanded}
      onTogglePlayer={(name) =>
        setExpanded((cur) => (cur === name ? null : name))
      }
      liveRegion={
        team.region === "bundle" ? undefined : team.region || undefined
      }
      bidder={bidder}
      purse={you === null ? null : { left: balance, budget: g.settings.budget }}
      entries={entries}
      sides={sides}
      regions={regions}
      bidPanel={
        <AuctionBiddingPanel
          currentHighestBid={highBid}
          currentBidder={bidder}
          msLeft={msLeft}
          ticking={Boolean(auction) && paused === null}
          balance={balance}
          team={team}
          canBid={you !== null && paused === null}
          disabledLabel={
            you === null ? "Watching" : paused !== null ? "Paused" : undefined
          }
          onBid={handleBid}
          you={you === null ? undefined : playerName}
        />
      }
    />
  );
}

export default GamePage;
