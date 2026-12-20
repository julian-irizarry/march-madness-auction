//! A real server on a loopback port, with a hand-moved clock and the 2026 season.

#![allow(dead_code)]

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use mma_core::Millis;
use mma_server::{App, Clock, Config, Limits, Store};
use mma_tournament::time::parse_utc;
use mma_tournament::{Match, Status, espn};
use serde_json::{Value, json};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{self, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

const Y2026: &str = include_str!("../../../tournament/tests/fixtures/espn-2026.json");

/// The day before the round of 64: the field is set and games can start.
pub fn before_tipoff() -> Millis {
    parse_utc("2026-03-18T12:00Z").unwrap()
}

/// 2026 as published, with every game final.
pub fn finals() -> Vec<Match> {
    espn::parse(Y2026).unwrap()
}

/// 2026 as on Selection Sunday: the same games, none played.
pub fn unplayed() -> Vec<Match> {
    let mut matches = finals();
    for m in &mut matches {
        m.status = Status::Scheduled;
        for side in &mut m.sides {
            side.score = None;
        }
    }
    matches
}

/// A database file removed when dropped.
pub struct TempDb(PathBuf);

impl TempDb {
    pub fn new() -> Self {
        static N: AtomicUsize = AtomicUsize::new(0);
        let n = N.fetch_add(1, Ordering::Relaxed);
        let path =
            std::env::temp_dir().join(format!("mma-test-{}-{n}.sqlite3", std::process::id()));
        let db = TempDb(path);
        db.remove();
        db
    }

    pub fn path(&self) -> &Path {
        &self.0
    }

    fn remove(&self) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", self.0.display()));
        }
    }
}

impl Drop for TempDb {
    fn drop(&mut self) {
        self.remove();
    }
}

pub struct Server {
    pub addr: SocketAddr,
    pub app: App,
    pub clock: Clock,
    pub http: reqwest::Client,
    serve: JoinHandle<()>,
}

/// A seat in a game: the code, the player number and the `mma=...` cookie.
pub struct Seat {
    pub code: String,
    pub player: u64,
    pub cookie: String,
}

impl Server {
    pub async fn start(db: &Path, clock: &Clock) -> Self {
        Self::start_with(db, clock, Limits::default()).await
    }

    pub async fn start_with(db: &Path, clock: &Clock, limits: Limits) -> Self {
        let store = Store::open(db).await.unwrap();
        let config = Config {
            season: Some(2026),
            ..Config::default()
        };
        let app = App::start(config, store, clock.clone(), limits).await;
        app.seasons.update(2026, unplayed()).await.unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let service = app
            .router(None)
            .into_make_service_with_connect_info::<SocketAddr>();
        let serve = tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
        Server {
            addr,
            app,
            clock: clock.clone(),
            http: reqwest::Client::new(),
            serve,
        }
    }

    pub async fn stop(self) {
        self.app.stop().await;
        self.serve.abort();
    }

    pub fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.addr)
    }

    pub fn origin(&self) -> String {
        format!("http://{}", self.addr)
    }

    pub fn post(&self, path: &str, body: Value) -> reqwest::RequestBuilder {
        self.http
            .post(self.url(path))
            .header("origin", self.origin())
            .json(&body)
    }

    pub async fn create(&self, name: &str) -> Seat {
        self.create_with(json!({ "name": name })).await
    }

    pub async fn create_with(&self, body: Value) -> Seat {
        let res = self.post("/api/games", body).send().await.unwrap();
        assert_eq!(res.status(), 201, "create");
        seat(res).await
    }

    pub async fn join(&self, code: &str, name: &str) -> Seat {
        let res = self
            .post(&format!("/api/games/{code}/join"), json!({ "name": name }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), 201, "join");
        seat(res).await
    }

    pub async fn view(&self, code: &str, cookie: Option<&str>) -> Value {
        let mut req = self.http.get(self.url(&format!("/api/games/{code}")));
        if let Some(cookie) = cookie {
            req = req.header("cookie", cookie);
        }
        let res = req.send().await.unwrap();
        assert_eq!(res.status(), 200);
        res.json().await.unwrap()
    }

    pub async fn try_connect(
        &self,
        code: &str,
        cookie: Option<&str>,
        origin: &str,
    ) -> Result<Client, tungstenite::Error> {
        let mut req = format!("ws://{}/api/games/{code}/ws", self.addr)
            .into_client_request()
            .unwrap();
        req.headers_mut().insert("origin", origin.parse().unwrap());
        if let Some(cookie) = cookie {
            req.headers_mut().insert("cookie", cookie.parse().unwrap());
        }
        let (ws, _) = tokio_tungstenite::connect_async(req).await?;
        Ok(Client { ws })
    }

    /// Connects and reads the snapshot.
    pub async fn connect(&self, code: &str, cookie: Option<&str>) -> (Client, Value) {
        let mut client = self
            .try_connect(code, cookie, &self.origin())
            .await
            .unwrap();
        let snapshot = client.recv().await;
        assert_eq!(snapshot["type"], "snapshot");
        (client, snapshot)
    }
}

async fn seat(res: reqwest::Response) -> Seat {
    let cookie = res.headers()["set-cookie"]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    let body: Value = res.json().await.unwrap();
    Seat {
        code: body["code"].as_str().unwrap().to_string(),
        player: body["player"].as_u64().unwrap(),
        cookie,
    }
}

pub struct Client {
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
}

impl Client {
    pub async fn send(&mut self, msg: Value) {
        self.ws.send(Message::text(msg.to_string())).await.unwrap();
    }

    pub async fn send_raw(&mut self, text: &str) {
        self.ws.send(Message::text(text)).await.unwrap();
    }

    /// The next JSON message, skipping pings.
    pub async fn recv(&mut self) -> Value {
        loop {
            let msg = tokio::time::timeout(Duration::from_secs(5), self.ws.next())
                .await
                .expect("a message within 5 s")
                .expect("socket open")
                .unwrap();
            match msg {
                Message::Text(text) => return serde_json::from_str(&text).unwrap(),
                Message::Ping(_) | Message::Pong(_) => continue,
                other => panic!("unexpected {other:?}"),
            }
        }
    }

    /// Reads until the server closes, returning its close code.
    pub async fn closed(&mut self) -> Option<u16> {
        loop {
            let msg = tokio::time::timeout(Duration::from_secs(5), self.ws.next())
                .await
                .expect("a message within 5 s");
            match msg {
                Some(Ok(Message::Close(frame))) => return frame.map(|f| u16::from(f.code)),
                Some(Ok(_)) => continue,
                Some(Err(_)) | None => return None,
            }
        }
    }

    /// Reads until a message matches, failing on any reject or error on the way.
    pub async fn until(&mut self, what: impl Fn(&Value) -> bool) -> Value {
        for _ in 0..64 {
            let msg = self.recv().await;
            if what(&msg) {
                return msg;
            }
            assert!(
                msg["type"] != "reject" && msg["type"] != "error",
                "unexpected {msg}"
            );
        }
        panic!("gave up waiting");
    }

    pub async fn event(&mut self, name: &str) -> Value {
        self.until(|m| m["type"] == "event" && m["event"] == name)
            .await
    }

    pub async fn reply(&mut self, req: u64) -> Value {
        self.until(|m| m["req"] == req).await
    }
}
