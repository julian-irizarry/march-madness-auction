//! SQLite in WAL mode. The events table is the truth; snapshots only make loading faster.

use std::fmt;
use std::path::Path;
use std::time::Duration;

use mma_core::{Event, Field, Game, Millis, PlayerId};
use mma_tournament::Match;
use sqlx::sqlite::{
    SqliteConnectOptions, SqliteJournalMode, SqlitePool, SqlitePoolOptions, SqliteSynchronous,
};

use crate::code::GameCode;

const SCHEMA_V1: &str = "
create table games (
    code text primary key,
    year integer not null,
    field text not null,
    phase text not null check (phase in ('lobby', 'auction', 'drafted')),
    created_at integer not null,
    updated_at integer not null
) strict;
create index games_by_phase on games (phase, updated_at);

create table events (
    game text not null references games (code) on delete cascade,
    seq integer not null,
    at integer not null,
    body text not null,
    primary key (game, seq)
) strict, without rowid;

create table snapshots (
    game text primary key references games (code) on delete cascade,
    seq integer not null,
    body text not null
) strict;

create table sessions (
    token_hash blob primary key,
    game text not null references games (code) on delete cascade,
    player integer not null,
    created_at integer not null
) strict;
create index sessions_by_player on sessions (game, player);

create table matches (
    year integer not null,
    id text not null,
    body text not null,
    primary key (year, id)
) strict;

pragma user_version = 1;
";

/// A hard size limit, as the volume's requested size isn't enforced: 1 GiB in 4 KiB pages.
/// Writes past it fail, so the lobby and event caps should be hit long before.
const MAX_PAGES: u32 = 262_144;

#[derive(Debug)]
pub enum StoreError {
    Sql(sqlx::Error),
    Json(serde_json::Error),
    Corrupt(String),
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            StoreError::Sql(e) => write!(f, "database: {e}"),
            StoreError::Json(e) => write!(f, "stored JSON: {e}"),
            StoreError::Corrupt(what) => write!(f, "stored data is inconsistent: {what}"),
        }
    }
}

impl std::error::Error for StoreError {}

impl From<sqlx::Error> for StoreError {
    fn from(e: sqlx::Error) -> Self {
        StoreError::Sql(e)
    }
}

impl From<serde_json::Error> for StoreError {
    fn from(e: serde_json::Error) -> Self {
        StoreError::Json(e)
    }
}

pub type StoreResult<T> = Result<T, StoreError>;

/// A game as loaded: its state after every stored event, and the number of the last one.
pub struct StoredGame {
    pub year: i32,
    pub field: Field,
    pub game: Game,
    pub seq: u64,
}

#[derive(Clone)]
pub struct Store {
    pool: SqlitePool,
}

impl Store {
    /// Closes every connection, so SQLite checkpoints and removes its WAL file.
    pub async fn close(&self) {
        self.pool.close().await;
    }

    pub async fn open(path: &Path) -> StoreResult<Self> {
        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .foreign_keys(true)
            .busy_timeout(Duration::from_secs(5))
            .pragma("max_page_count", MAX_PAGES.to_string());
        let pool = SqlitePoolOptions::new()
            .max_connections(4)
            .connect_with(options)
            .await?;
        let store = Store { pool };
        store.migrate().await?;
        Ok(store)
    }

    async fn migrate(&self) -> StoreResult<()> {
        let (version,): (i64,) = sqlx::query_as("pragma user_version")
            .fetch_one(&self.pool)
            .await?;
        if version < 1 {
            let mut tx = self.pool.begin().await?;
            sqlx::raw_sql(SCHEMA_V1).execute(&mut *tx).await?;
            tx.commit().await?;
        }
        Ok(())
    }

    /// Stores a new game with its `Created` event and the host's session. False if the
    /// code is taken.
    pub async fn create_game(
        &self,
        code: &GameCode,
        year: i32,
        field: &Field,
        created: &Event,
        at: Millis,
        host_token: &[u8; 32],
    ) -> StoreResult<bool> {
        let mut tx = self.pool.begin().await?;
        let inserted = sqlx::query(
            "insert into games (code, year, field, phase, created_at, updated_at)
             values (?, ?, ?, 'lobby', ?, ?) on conflict do nothing",
        )
        .bind(code.as_str())
        .bind(year)
        .bind(serde_json::to_string(field)?)
        .bind(at)
        .bind(at)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if inserted == 0 {
            return Ok(false);
        }
        sqlx::query("insert into events (game, seq, at, body) values (?, 1, ?, ?)")
            .bind(code.as_str())
            .bind(at)
            .bind(serde_json::to_string(created)?)
            .execute(&mut *tx)
            .await?;
        insert_session(&mut tx, code, host_token, PlayerId(0), at).await?;
        tx.commit().await?;
        Ok(true)
    }

    /// Appends events numbered from `first_seq`, in one transaction with what they imply:
    /// the game's phase, sessions of players who left, and a new player's session.
    pub async fn append(
        &self,
        code: &GameCode,
        first_seq: u64,
        at: Millis,
        events: &[Event],
        session: Option<(&[u8; 32], PlayerId)>,
    ) -> StoreResult<()> {
        let mut tx = self.pool.begin().await?;
        for (i, event) in events.iter().enumerate() {
            sqlx::query("insert into events (game, seq, at, body) values (?, ?, ?, ?)")
                .bind(code.as_str())
                .bind((first_seq + i as u64) as i64)
                .bind(at)
                .bind(serde_json::to_string(event)?)
                .execute(&mut *tx)
                .await?;
            let phase = match event {
                Event::AuctionStarted { .. } => Some("auction"),
                Event::AuctionEnded { .. } => Some("drafted"),
                _ => None,
            };
            if let Some(phase) = phase {
                sqlx::query("update games set phase = ? where code = ?")
                    .bind(phase)
                    .bind(code.as_str())
                    .execute(&mut *tx)
                    .await?;
            }
            if let Event::PlayerLeft { player } | Event::PlayerKicked { player } = event {
                sqlx::query("delete from sessions where game = ? and player = ?")
                    .bind(code.as_str())
                    .bind(i64::from(player.0))
                    .execute(&mut *tx)
                    .await?;
            }
        }
        if let Some((hash, player)) = session {
            insert_session(&mut tx, code, hash, player, at).await?;
        }
        sqlx::query("update games set updated_at = ? where code = ?")
            .bind(at)
            .bind(code.as_str())
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn save_snapshot(&self, code: &GameCode, seq: u64, game: &Game) -> StoreResult<()> {
        sqlx::query(
            "insert into snapshots (game, seq, body) values (?, ?, ?)
             on conflict (game) do update set seq = excluded.seq, body = excluded.body",
        )
        .bind(code.as_str())
        .bind(seq as i64)
        .bind(serde_json::to_string(game)?)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// The latest snapshot with the events after it applied.
    pub async fn load_game(&self, code: &GameCode) -> StoreResult<Option<StoredGame>> {
        let row: Option<(i64, String)> =
            sqlx::query_as("select year, field from games where code = ?")
                .bind(code.as_str())
                .fetch_optional(&self.pool)
                .await?;
        let Some((year, field)) = row else {
            return Ok(None);
        };
        let snapshot: Option<(i64, String)> =
            sqlx::query_as("select seq, body from snapshots where game = ?")
                .bind(code.as_str())
                .fetch_optional(&self.pool)
                .await?;
        let (mut game, mut seq) = match snapshot {
            Some((seq, body)) => (Some(serde_json::from_str::<Game>(&body)?), seq),
            None => (None, 0),
        };
        let rows: Vec<(i64, String)> =
            sqlx::query_as("select seq, body from events where game = ? and seq > ? order by seq")
                .bind(code.as_str())
                .bind(seq)
                .fetch_all(&self.pool)
                .await?;
        for (n, body) in rows {
            if n != seq + 1 {
                return Err(StoreError::Corrupt(format!(
                    "{code} skips from event {seq} to {n}"
                )));
            }
            let event: Event = serde_json::from_str(&body)?;
            match &mut game {
                Some(game) => game.apply(&event),
                None => game = Game::from_created(&event),
            }
            seq = n;
        }
        let game =
            game.ok_or_else(|| StoreError::Corrupt(format!("{code} has no Created event")))?;
        Ok(Some(StoredGame {
            year: year as i32,
            field: serde_json::from_str(&field)?,
            game,
            seq: seq as u64,
        }))
    }

    pub async fn games_in_auction(&self) -> StoreResult<Vec<GameCode>> {
        let rows: Vec<(String,)> = sqlx::query_as("select code from games where phase = 'auction'")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows
            .into_iter()
            .filter_map(|(c,)| GameCode::parse(&c))
            .collect())
    }

    pub async fn session(
        &self,
        code: &GameCode,
        token_hash: &[u8; 32],
    ) -> StoreResult<Option<PlayerId>> {
        let row: Option<(i64,)> =
            sqlx::query_as("select player from sessions where token_hash = ? and game = ?")
                .bind(token_hash.as_slice())
                .bind(code.as_str())
                .fetch_optional(&self.pool)
                .await?;
        Ok(row.map(|(p,)| PlayerId(p as u32)))
    }

    /// Deletes lobbies nobody has touched since `before`, with everything they own.
    pub async fn count_lobbies(&self) -> StoreResult<u64> {
        let (n,): (i64,) = sqlx::query_as("select count(*) from games where phase = 'lobby'")
            .fetch_one(&self.pool)
            .await?;
        Ok(n as u64)
    }

    pub async fn delete_stale_lobbies(&self, before: Millis) -> StoreResult<u64> {
        let deleted = sqlx::query("delete from games where phase = 'lobby' and updated_at < ?")
            .bind(before)
            .execute(&self.pool)
            .await?
            .rows_affected();
        Ok(deleted)
    }

    pub async fn save_matches(&self, year: i32, matches: &[Match]) -> StoreResult<()> {
        let mut tx = self.pool.begin().await?;
        for m in matches {
            sqlx::query(
                "insert into matches (year, id, body) values (?, ?, ?)
                 on conflict (year, id) do update set body = excluded.body",
            )
            .bind(year)
            .bind(m.id.as_str())
            .bind(serde_json::to_string(m)?)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    pub async fn load_matches(&self, year: i32) -> StoreResult<Vec<Match>> {
        let rows: Vec<(String,)> = sqlx::query_as("select body from matches where year = ?")
            .bind(year)
            .fetch_all(&self.pool)
            .await?;
        rows.iter()
            .map(|(body,)| serde_json::from_str(body).map_err(StoreError::from))
            .collect()
    }
}

async fn insert_session(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    code: &GameCode,
    hash: &[u8; 32],
    player: PlayerId,
    at: Millis,
) -> StoreResult<()> {
    sqlx::query("insert into sessions (token_hash, game, player, created_at) values (?, ?, ?, ?)")
        .bind(hash.as_slice())
        .bind(code.as_str())
        .bind(i64::from(player.0))
        .bind(at)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
