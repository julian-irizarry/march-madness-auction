import React, { useMemo } from "react";

import type { Match } from "./api/protocol";
import { lotTeam, ownerOf, playerInfos, teamNames } from "./game/teams";
import type { GameState, UseGame } from "./game/useGame";
import "./css/Fonts.css";
import "./css/BloodbathPages.css";
import "./css/ViewPage.css";

interface LeaderboardEntry {
  name: string;
  points: number;
  balance: number;
  spent: number;
  teamsOwned: number;
  alive: number;
  teams: Array<{
    name: string;
    seed: number;
    purchasePrice: number;
    points: number;
  }>;
}

interface SeedCost {
  seed: number;
  avgCost: number;
  totalSpent: number;
  teamsSold: number;
}

interface SaleRecord {
  team: string;
  seed: number;
  region: string;
  buyer: string;
  price: number;
}

interface StatsData {
  gameId: string;
  leaderboard: LeaderboardEntry[];
  avgCostPerSeed: SeedCost[];
  auctionHistory: SaleRecord[];
  totalTeamsSold: number;
  totalTeamsUnsold: number;
}

function formatCurrency(value: number) {
  return `$${Math.max(0, Math.round(value)).toLocaleString()}`;
}

/** Everything on the page, from the drafted game and the latest results. */
function buildStats(state: GameState, matches: Map<string, Match>): StatsData {
  const { game, field, code } = state;
  const names = teamNames(matches);
  const players = playerInfos(
    game,
    field,
    names,
    code,
    matches,
    state.standings,
  );
  const byId = new Map(
    Object.entries(game.players).map(([id, p]) => [Number(id), p.name]),
  );

  const leaderboard = state.standings.map((s) => {
    const info = players.get(byId.get(s.player) ?? "");
    return {
      name: s.name,
      points: s.points,
      balance: info?.balance ?? 0,
      spent: s.spent,
      teamsOwned: s.lots,
      alive: s.alive,
      teams: (info?.teams ?? []).map((t) => ({
        name: t.shortName,
        seed: t.seed,
        purchasePrice: t.purchasePrice ?? 0,
        points: t.points ?? 0,
      })),
    };
  });

  const sales = game.lots
    .map((lot) => ({ lot, owner: ownerOf(game, lot.id) }))
    .filter((x) => x.owner !== null)
    .sort((a, b) => a.owner!.at - b.owner!.at)
    .map(({ lot, owner }) => {
      const team = lotTeam(lot, field, names);
      return {
        team: team.shortName,
        seed: team.seed,
        region: team.region,
        buyer: owner!.name,
        price: owner!.price,
      };
    });

  const seeds = new Map<number, { total: number; count: number }>();
  sales.forEach((sale) => {
    const entry = seeds.get(sale.seed) ?? { total: 0, count: 0 };
    seeds.set(sale.seed, {
      total: entry.total + sale.price,
      count: entry.count + 1,
    });
  });
  const avgCostPerSeed = Array.from(seeds.entries())
    .sort(([a], [b]) => a - b)
    .map(([seed, { total, count }]) => ({
      seed,
      avgCost: total / count,
      totalSpent: total,
      teamsSold: count,
    }));

  return {
    gameId: code,
    leaderboard,
    avgCostPerSeed,
    auctionHistory: sales,
    totalTeamsSold: sales.length,
    totalTeamsUnsold: game.lots.length - sales.length,
  };
}

function liveGames(matches: Map<string, Match>): Match[] {
  return Array.from(matches.values())
    .filter((m) => m.status.state === "live")
    .sort((a, b) => a.starts_at - b.starts_at);
}

interface ViewPageProps {
  game: UseGame;
  state: GameState;
}

function ViewPage({ game, state }: ViewPageProps) {
  const stats = useMemo(
    () => buildStats(state, game.matches),
    [state, game.matches],
  );
  const live = useMemo(() => liveGames(game.matches), [game.matches]);

  return (
    <div className="bloodbath-page">
      <div className="bloodbath-page__inner">
        {/* Header */}
        <div className="view-page__header">
          <div className="view-page__header-left">
            <div className="graveyard-bracket__brand">
              <div className="graveyard-bracket__brand-main">Stats</div>
              <div className="graveyard-bracket__brand-accent">Dashboard</div>
            </div>
            {live.length > 0 && (
              <span className="view-page__live-badge">
                <span className="view-page__live-dot" />
                {live.length} {live.length === 1 ? "game" : "games"} live
              </span>
            )}
            <span className="view-page__game-id">Game {stats.gameId}</span>
          </div>
        </div>

        {/* Summary chips */}
        <div className="view-page__summary">
          <div className="summary-chip">
            <span className="summary-chip__value">
              {stats.leaderboard.length}
            </span>
            <span className="summary-chip__label">Players</span>
          </div>
          <div className="summary-chip">
            <span className="summary-chip__value">{stats.totalTeamsSold}</span>
            <span className="summary-chip__label">Teams Sold</span>
          </div>
          <div className="summary-chip">
            <span className="summary-chip__value">
              {stats.totalTeamsUnsold}
            </span>
            <span className="summary-chip__label">Unsold</span>
          </div>
          <div className="summary-chip">
            <span className="summary-chip__value">
              {formatCurrency(
                stats.leaderboard.reduce((sum, p) => sum + p.spent, 0),
              )}
            </span>
            <span className="summary-chip__label">Total Spent</span>
          </div>
        </div>

        <div className="view-page__grid">
          {/* Leaderboard */}
          <div className="stat-card view-page__grid--full">
            <h2 className="stat-card__title">Leaderboard</h2>
            <table className="stat-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th>Points</th>
                  <th>Spent</th>
                  <th>Alive</th>
                  <th>Teams</th>
                </tr>
              </thead>
              <tbody>
                {stats.leaderboard.map((player, index) => (
                  <tr key={player.name}>
                    <td className="stat-table__rank">{index + 1}</td>
                    <td className="stat-table__name">{player.name}</td>
                    <td className="stat-table__number stat-table__gold">
                      {player.points}
                    </td>
                    <td className="stat-table__number stat-table__ember">
                      {formatCurrency(player.spent)}
                    </td>
                    <td className="stat-table__number">
                      {player.alive}/{player.teamsOwned}
                    </td>
                    <td>
                      <div className="stat-table__teams">
                        {player.teams.map((team) => (
                          <span
                            className="stat-table__team-chip"
                            key={team.name}
                          >
                            {team.name} ({team.seed}) —{" "}
                            {formatCurrency(team.purchasePrice)}
                            {team.points > 0 ? ` · ${team.points} pts` : ""}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {live.length > 0 && (
            <div className="stat-card view-page__grid--full">
              <h2 className="stat-card__title">Live Now</h2>
              <table className="stat-table">
                <tbody>
                  {live.map((m) => (
                    <tr key={m.id}>
                      {m.sides.map((side) => (
                        <td key={side.team} className="stat-table__name">
                          {side.name}{" "}
                          <span className="stat-table__gold">
                            {side.score ?? 0}
                          </span>
                        </td>
                      ))}
                      <td className="stat-table__number">
                        {m.status.state === "live"
                          ? `${m.status.period > 2 ? "OT" : m.status.period === 1 ? "1st" : "2nd"} ${m.status.clock}`
                          : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Avg Cost Per Seed */}
          <div className="stat-card">
            <h2 className="stat-card__title">Avg Cost Per Seed</h2>
            <table className="stat-table">
              <thead>
                <tr>
                  <th>Seed</th>
                  <th>Avg Cost</th>
                  <th>Total</th>
                  <th>Sold</th>
                </tr>
              </thead>
              <tbody>
                {stats.avgCostPerSeed.map((entry) => (
                  <tr key={entry.seed}>
                    <td className="stat-table__number stat-table__gold">
                      #{entry.seed}
                    </td>
                    <td className="stat-table__number stat-table__ember">
                      {formatCurrency(entry.avgCost)}
                    </td>
                    <td className="stat-table__number">
                      {formatCurrency(entry.totalSpent)}
                    </td>
                    <td className="stat-table__number">{entry.teamsSold}</td>
                  </tr>
                ))}
                {stats.avgCostPerSeed.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      style={{
                        textAlign: "center",
                        color: "var(--bloodbath-copy-muted)",
                      }}
                    >
                      No sales yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Auction History */}
          <div className="stat-card">
            <h2 className="stat-card__title">Auction History</h2>
            <div className="auction-history">
              <table className="stat-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Team</th>
                    <th>Seed</th>
                    <th>Buyer</th>
                    <th>Price</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.auctionHistory.map((sale, index) => (
                    <tr key={index}>
                      <td
                        className="stat-table__number"
                        style={{ color: "var(--bloodbath-copy-muted)" }}
                      >
                        {index + 1}
                      </td>
                      <td className="stat-table__name">{sale.team}</td>
                      <td className="stat-table__number">#{sale.seed}</td>
                      <td>
                        {sale.buyer || (
                          <span
                            style={{ color: "var(--bloodbath-copy-muted)" }}
                          >
                            Unsold
                          </span>
                        )}
                      </td>
                      <td className="stat-table__number stat-table__ember">
                        {sale.price > 0 ? formatCurrency(sale.price) : "—"}
                      </td>
                    </tr>
                  ))}
                  {stats.auctionHistory.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        style={{
                          textAlign: "center",
                          color: "var(--bloodbath-copy-muted)",
                        }}
                      >
                        No auctions completed yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ViewPage;
