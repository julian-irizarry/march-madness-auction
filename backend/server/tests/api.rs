mod common;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::*;
use mma_server::{Clock, Limits, Store};
use mma_tournament::{Match, Source, SourceError};
use serde_json::{Value, json};

const BID_CLOCK: i64 = 8_000;
const OPEN_CLOCK: i64 = 15_000;
const BETWEEN: i64 = 3_000;
const COUNTDOWN: i64 = mma_core::START_COUNTDOWN_MS;

/// Host and one guest in a lobby, both connected.
async fn lobby(server: &Server) -> (Seat, Seat, Client, Client) {
    let host = server.create("Priya").await;
    let guest = server.join(&host.code, "Dev").await;
    let (h, _) = server.connect(&host.code, Some(&host.cookie)).await;
    let (g, _) = server.connect(&host.code, Some(&guest.cookie)).await;
    (host, guest, h, g)
}

/// Starts the auction, runs out the countdown and returns the lot on the block.
async fn start(clock: &Clock, h: &mut Client, g: &mut Client) -> u64 {
    h.send(json!({ "req": 1, "cmd": "start" })).await;
    let started = h.event("auction_started").await;
    assert_eq!(started["opens"], clock.now() + COUNTDOWN);
    let ack = h.recv().await;
    assert_eq!(
        ack,
        json!({ "type": "ack", "req": 1, "seq": started["seq"] })
    );
    g.event("auction_started").await;
    clock.advance(COUNTDOWN);
    let opened = h.event("lot_opened").await;
    g.event("lot_opened").await;
    opened["lot"].as_u64().unwrap()
}

#[tokio::test]
async fn players_bid_and_everyone_sees_the_same_auction() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;

    let host = server.create("Priya").await;
    let (mut h, snap) = server.connect(&host.code, Some(&host.cookie)).await;
    assert_eq!(snap["you"], 0);
    assert_eq!(snap["game"]["phase"]["phase"], "lobby");
    assert_eq!(snap["field"]["slots"].as_array().unwrap().len(), 64);
    assert_eq!(snap["game"]["lots"].as_array().unwrap().len(), 58);

    let guest = server.join(&host.code, "Dev").await;
    assert_eq!(guest.player, 1);
    let joined = h.event("player_joined").await;
    assert_eq!(joined["name"], "Dev");
    let (mut g, snap) = server.connect(&host.code, Some(&guest.cookie)).await;
    assert_eq!(snap["you"], 1);
    assert_eq!(snap["seq"], joined["seq"]);

    let lot = start(&clock, &mut h, &mut g).await;

    // Dev bids; the event reaches Dev before the ack, and reaches Priya too.
    g.send(json!({ "req": 2, "cmd": "bid", "lot": lot, "amount": 5 }))
        .await;
    let bid = g.recv().await;
    assert_eq!(bid["event"], "bid_placed");
    assert_eq!(bid["player"], 1);
    // A first bid doesn't cut the open clock short.
    assert_eq!(bid["deadline"], before_tipoff() + COUNTDOWN + OPEN_CLOCK);
    assert_eq!(g.recv().await["type"], "ack");
    assert_eq!(h.event("bid_placed").await["seq"], bid["seq"]);

    // Priya's matching bid is checked against Dev's and refused.
    h.send(json!({ "req": 3, "cmd": "bid", "lot": lot, "amount": 5 }))
        .await;
    assert_eq!(
        h.recv().await,
        json!({ "type": "reject", "req": 3, "reason": "too_low", "high": 5 })
    );

    clock.advance(OPEN_CLOCK);
    let sold = g.event("lot_sold").await;
    assert_eq!(
        (sold["player"].clone(), sold["price"].clone()),
        (json!(1), json!(5))
    );
    assert_eq!(h.event("lot_sold").await["seq"], sold["seq"]);

    clock.advance(BETWEEN);
    let next = h.event("lot_opened").await;
    assert_ne!(next["lot"], lot);

    let view = server.view(&host.code, Some(&guest.cookie)).await;
    assert_eq!(view["you"], 1);
    assert_eq!(view["game"]["players"]["1"]["balance"], 95);
    let rows = view["standings"].as_array().unwrap();
    let dev = rows.iter().find(|r| r["name"] == "Dev").unwrap();
    assert_eq!(
        (dev["name"].clone(), dev["spent"].clone()),
        (json!("Dev"), json!(5))
    );
    server.stop().await;
}

#[tokio::test]
async fn the_session_decides_who_may_do_what() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let (host, guest, mut h, mut g) = lobby(&server).await;

    // Joining again with the cookie keeps the seat.
    let again = server
        .post(
            &format!("/api/games/{}/join", host.code),
            json!({ "name": "Someone" }),
        )
        .header("cookie", &guest.cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(again.json::<Value>().await.unwrap()["player"], 1);

    g.send(json!({ "req": 1, "cmd": "start" })).await;
    assert_eq!(g.reply(1).await["reason"], "not_host");
    g.send(json!({ "req": 2, "cmd": "kick", "player": 0 }))
        .await;
    assert_eq!(g.reply(2).await["reason"], "not_host");

    // Without a cookie a socket only watches.
    let (mut watcher, snap) = server.connect(&host.code, None).await;
    assert_eq!(snap["you"], Value::Null);
    watcher.send(json!({ "req": 1, "cmd": "leave" })).await;
    assert_eq!(watcher.reply(1).await["reason"], "not_a_player");

    // The server's own commands can't be sent.
    g.send(json!({ "req": 3, "cmd": "tick" })).await;
    assert_eq!(
        g.recv().await,
        json!({ "type": "error", "req": null, "error": "bad_message" })
    );
    g.send_raw("not json").await;
    assert_eq!(g.recv().await["error"], "bad_message");

    let lot = start(&clock, &mut h, &mut g).await;
    g.send(json!({ "req": 4, "cmd": "bid", "lot": lot + 1, "amount": 1 }))
        .await;
    assert_eq!(g.reply(4).await["reason"], "wrong_lot");
    g.send(json!({ "req": 5, "cmd": "bid", "lot": lot, "amount": 101 }))
        .await;
    assert_eq!(
        g.reply(5).await,
        json!({ "type": "reject", "req": 5, "reason": "over_balance", "balance": 100 })
    );
    watcher
        .send(json!({ "req": 2, "cmd": "bid", "lot": lot, "amount": 1 }))
        .await;
    assert_eq!(watcher.reply(2).await["reason"], "not_a_player");

    // Joining is for the lobby only.
    let late = server
        .post(
            &format!("/api/games/{}/join", host.code),
            json!({ "name": "Late" }),
        )
        .send()
        .await
        .unwrap();
    assert_eq!(late.status(), 409);
    assert_eq!(
        late.json::<Value>().await.unwrap()["reason"],
        "not_in_lobby"
    );
    server.stop().await;
}

#[tokio::test]
async fn a_kicked_player_loses_the_seat() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let (host, guest, mut h, mut g) = lobby(&server).await;

    h.send(json!({ "req": 1, "cmd": "kick", "player": guest.player }))
        .await;
    h.event("player_kicked").await;
    g.event("player_kicked").await;
    assert_eq!(
        server.view(&host.code, Some(&guest.cookie)).await["you"],
        Value::Null
    );
    g.send(json!({ "req": 1, "cmd": "leave" })).await;
    assert_eq!(g.reply(1).await["reason"], "not_a_player");
    server.stop().await;
}

#[tokio::test]
async fn other_sites_and_bad_input_are_refused() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let host = server.create("Priya").await;

    let forged = server
        .http
        .post(server.url("/api/games"))
        .header("origin", "https://evil.example")
        .json(&json!({ "name": "Mallory" }))
        .send()
        .await
        .unwrap();
    assert_eq!(forged.status(), 403);
    let socket = server
        .try_connect(&host.code, Some(&host.cookie), "https://evil.example")
        .await;
    assert!(socket.is_err(), "cross-site socket was accepted");

    let long = server
        .post("/api/games", json!({ "name": "x".repeat(40) }))
        .send()
        .await
        .unwrap();
    assert_eq!(long.status(), 409);
    assert_eq!(long.json::<Value>().await.unwrap()["reason"], "bad_name");

    let mut settings = serde_json::to_value(mma_core::Settings::default()).unwrap();
    settings["budget"] = json!(0);
    let bad = server
        .post(
            "/api/games",
            json!({ "name": "Priya", "settings": settings }),
        )
        .send()
        .await
        .unwrap();
    assert_eq!(bad.json::<Value>().await.unwrap()["reason"], "bad_settings");

    let huge = server
        .post("/api/games", json!({ "name": "y".repeat(20_000) }))
        .send()
        .await
        .unwrap();
    assert_eq!(huge.status(), 413);

    for code in ["ZZZZZZ", &host.code.to_lowercase(), "../.."] {
        let res = server
            .http
            .get(server.url(&format!("/api/games/{code}")))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), 404, "{code}");
    }
    assert_eq!(
        server
            .http
            .get(server.url("/api/nothing"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    server.stop().await;
}

#[tokio::test]
async fn game_creation_is_rate_limited() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    for _ in 0..5 {
        server.create("Priya").await;
    }
    let res = server
        .post("/api/games", json!({ "name": "Priya" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 429);
    assert_eq!(res.headers()["retry-after"], "600");
    clock.advance(10 * 60_000);
    server.create("Priya").await;
    server.stop().await;
}

#[tokio::test]
async fn games_cannot_be_made_after_tipoff() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let host = server.create("Priya").await;
    server.join(&host.code, "Dev").await;
    let (mut h, _) = server.connect(&host.code, Some(&host.cookie)).await;

    let season: Value = server
        .http
        .get(server.url("/api/season"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        (season["year"].clone(), season["open"].clone()),
        (json!(2026), json!(true))
    );

    clock.advance(2 * 24 * 60 * 60_000);
    let res = server
        .post("/api/games", json!({ "name": "Priya" }))
        .send()
        .await
        .unwrap();
    assert_eq!(
        res.json::<Value>().await.unwrap()["reason"],
        "tournament_started"
    );
    h.send(json!({ "req": 1, "cmd": "start" })).await;
    assert_eq!(h.reply(1).await["reason"], "tournament_started");
    server.stop().await;
}

#[tokio::test]
async fn practice_games_use_last_season_whenever_they_start() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff() + 30 * 24 * 60 * 60_000);
    let server = Server::start(db.path(), &clock).await;
    let season = |server: &Server| {
        let req = server.http.get(server.url("/api/season")).send();
        async move { req.await.unwrap().json::<Value>().await.unwrap() }
    };
    let practice = json!({ "name": "Priya", "practice": true });

    // No bracket for the season before yet.
    assert_eq!(season(&server).await["practice"], Value::Null);
    let res = server
        .post("/api/games", practice.clone())
        .send()
        .await
        .unwrap();
    assert_eq!(res.json::<Value>().await.unwrap()["reason"], "no_field");

    server.app.seasons.update(2025, finals()).await.unwrap();
    let info = season(&server).await;
    assert_eq!(
        (info["open"].clone(), info["practice"].clone()),
        (json!(false), json!(2025))
    );
    let host = server.create_with(practice).await;
    let view = server.view(&host.code, None).await;
    assert_eq!(
        (view["year"].clone(), view["game"]["practice"].clone()),
        (json!(2025), json!(true))
    );

    // A month after tip-off, the auction still starts.
    let guest = server.join(&host.code, "Dev").await;
    let (mut h, _) = server.connect(&host.code, Some(&host.cookie)).await;
    let (mut g, _) = server.connect(&host.code, Some(&guest.cookie)).await;
    start(&clock, &mut h, &mut g).await;
    server.stop().await;
}

#[tokio::test]
async fn a_restart_picks_the_auction_up_where_it_was() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let (host, guest, mut h, mut g) = lobby(&server).await;
    let lot = start(&clock, &mut h, &mut g).await;
    g.send(json!({ "req": 2, "cmd": "bid", "lot": lot, "amount": 7 }))
        .await;
    g.reply(2).await;
    server.stop().await;

    // The pod is down for a minute, well past the lot's deadline.
    clock.advance(60_000);
    let server = Server::start(db.path(), &clock).await;
    let (mut h, snap) = server.connect(&host.code, Some(&host.cookie)).await;
    let block = &snap["game"]["phase"]["lot"];
    assert_eq!(block["state"], "bidding");
    assert_eq!(
        block["high"],
        json!({ "player": guest.player, "amount": 7 })
    );
    assert_eq!(block["deadline"], clock.now() + BID_CLOCK);

    clock.advance(BID_CLOCK);
    let sold = h.event("lot_sold").await;
    assert_eq!(
        (sold["lot"].clone(), sold["price"].clone()),
        (json!(lot), json!(7))
    );
    server.stop().await;
}

#[tokio::test]
async fn a_finished_auction_follows_the_tournament() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let (host, guest, mut h, mut g) = lobby(&server).await;
    let mut lot = start(&clock, &mut h, &mut g).await;
    drop(h);

    // Dev buys every lot for $1.
    let mut lots = 0;
    loop {
        g.send(json!({ "req": lots, "cmd": "bid", "lot": lot, "amount": 1 }))
            .await;
        let bid = g.event("bid_placed").await;
        g.reply(lots).await;
        lots += 1;
        clock.advance(bid["deadline"].as_i64().unwrap() - clock.now());
        g.event("lot_sold").await;
        clock.advance(BETWEEN);
        let next = g
            .until(|m| m["event"] == "lot_opened" || m["event"] == "auction_ended")
            .await;
        if next["event"] == "auction_ended" {
            break;
        }
        lot = next["lot"].as_u64().unwrap();
    }
    assert_eq!(lots, 58);

    // The game's task stops and the socket carries on with the drafted game.
    let snap = g.until(|m| m["type"] == "snapshot").await;
    assert_eq!(snap["game"]["phase"]["phase"], "drafted");
    let dev = |standings: &Value| {
        let rows = standings.as_array().unwrap();
        rows.iter().find(|r| r["name"] == "Dev").unwrap().clone()
    };
    assert_eq!(dev(&snap["standings"])["name"], "Dev");
    assert_eq!(dev(&snap["standings"])["points"], 0);
    assert_eq!(dev(&snap["standings"])["lots"], 58);

    g.send(json!({ "req": 99, "cmd": "pause" })).await;
    assert_eq!(g.reply(99).await["reason"], "not_host");

    // Results arrive: every round-of-64-onward win is Dev's, one point each.
    server.app.seasons.update(2026, finals()).await.unwrap();
    let season = g.until(|m| m["type"] == "season").await;
    assert_eq!(season["matches"].as_array().unwrap().len(), 67);
    assert_eq!(dev(&season["standings"])["points"], 63);
    assert_eq!(dev(&season["standings"])["alive"], 1);

    let view = server.view(&host.code, Some(&guest.cookie)).await;
    assert_eq!(view["game"]["phase"]["phase"], "drafted");
    assert_eq!(dev(&view["standings"])["points"], 63);
    server.stop().await;
}

#[tokio::test]
async fn an_unbid_lot_goes_unsold_on_its_own() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let (_, _, mut h, mut g) = lobby(&server).await;
    let lot = start(&clock, &mut h, &mut g).await;
    clock.advance(OPEN_CLOCK);
    assert_eq!(g.event("lot_unsold").await["lot"], lot);
    server.stop().await;
}

#[tokio::test]
async fn a_flooding_socket_is_slowed_then_closed() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let limits = Limits {
        socket_burst: 3,
        ..Limits::default()
    };
    let server = Server::start_with(db.path(), &clock, limits).await;
    let host = server.create("Priya").await;
    let (mut h, _) = server.connect(&host.code, Some(&host.cookie)).await;
    for req in 0..3 {
        h.send(json!({ "req": req, "cmd": "resume" })).await;
        assert_eq!(h.reply(req).await["reason"], "not_in_auction");
    }
    h.send(json!({ "req": 3, "cmd": "resume" })).await;
    assert_eq!(h.reply(3).await["error"], "rate_limited");
    // Keep going and the server hangs up with a policy close.
    for req in 4..60 {
        h.send(json!({ "req": req, "cmd": "resume" })).await;
    }
    assert_eq!(h.closed().await, Some(1008));
    server.stop().await;
}

#[tokio::test]
async fn a_game_at_its_event_cap_refuses_players_but_the_clock_runs() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let mut limits = Limits::default();
    // Created, joined and started; the clock opens the first lot past the cap.
    limits.games.events = 4;
    let server = Server::start_with(db.path(), &clock, limits).await;
    let (_, _, mut h, mut g) = lobby(&server).await;
    let lot = start(&clock, &mut h, &mut g).await;
    g.send(json!({ "req": 2, "cmd": "bid", "lot": lot, "amount": 1 }))
        .await;
    assert_eq!(g.reply(2).await["error"], "unavailable");
    clock.advance(OPEN_CLOCK);
    assert_eq!(g.event("lot_unsold").await["lot"], lot);
    server.stop().await;
}

#[tokio::test]
async fn new_games_stop_at_the_lobby_cap() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let mut limits = Limits::default();
    limits.games.lobbies = 2;
    let server = Server::start_with(db.path(), &clock, limits).await;
    server.create("Priya").await;
    server.create("Dev").await;
    let res = server
        .post("/api/games", json!({ "name": "Tasha" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 503);
    server.stop().await;
}

struct Fake(Arc<Mutex<Vec<Match>>>);

impl Source for Fake {
    async fn season(&self, _year: i32) -> Result<Vec<Match>, SourceError> {
        let matches = self.0.lock().unwrap().clone();
        Ok(matches)
    }
}

#[tokio::test]
async fn the_poller_saves_what_the_source_publishes() {
    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let mut updates = server.app.seasons.subscribe();
    let poller = server
        .app
        .spawn_poller(Fake(Arc::new(Mutex::new(finals()))));

    let update = tokio::time::timeout(Duration::from_secs(5), updates.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(update.year, 2026);
    assert_eq!(update.tournament.results().len(), 67);
    assert_eq!(
        Store::open(db.path())
            .await
            .unwrap()
            .load_matches(2026)
            .await
            .unwrap()
            .len(),
        67
    );

    let matches: Value = server
        .http
        .get(server.url("/api/seasons/2026"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(matches["matches"].as_array().unwrap().len(), 67);

    server.stop().await;
    tokio::time::timeout(Duration::from_secs(5), poller)
        .await
        .expect("the poller stops with the server")
        .unwrap();
}

#[tokio::test]
async fn every_visit_renews_the_seat_cookie() {
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;

    let db = TempDb::new();
    let clock = Clock::manual(before_tipoff());
    let server = Server::start(db.path(), &clock).await;
    let host = server.create("Priya").await;
    let path = format!("/api/games/{}", host.code);
    let renewed = |headers: &reqwest::header::HeaderMap| {
        headers
            .get("set-cookie")
            .map(|v| v.to_str().unwrap().to_string())
    };
    let fresh = |cookie: Option<String>| {
        let cookie = cookie.expect("a renewed cookie");
        assert!(cookie.starts_with(&format!("{};", host.cookie)), "{cookie}");
        assert!(cookie.contains("Max-Age=5184000"), "{cookie}");
        assert!(cookie.contains(&format!("Path={path}")), "{cookie}");
    };

    // Opening the game, as Continue does.
    let res = server
        .http
        .get(server.url(&path))
        .header("cookie", &host.cookie)
        .send()
        .await
        .unwrap();
    fresh(renewed(res.headers()));

    // Joining again.
    let res = server
        .post(&format!("{path}/join"), json!({ "name": "Priya" }))
        .header("cookie", &host.cookie)
        .send()
        .await
        .unwrap();
    fresh(renewed(res.headers()));

    // The socket's handshake.
    let mut req = format!(
        "ws://{}{path}/ws",
        server.url("").trim_start_matches("http://")
    )
    .into_client_request()
    .unwrap();
    req.headers_mut()
        .insert("origin", server.origin().parse().unwrap());
    req.headers_mut()
        .insert("cookie", host.cookie.parse().unwrap());
    let (_ws, res) = tokio_tungstenite::connect_async(req).await.unwrap();
    let cookie = res
        .headers()
        .get("set-cookie")
        .map(|v| v.to_str().unwrap().to_string());
    fresh(cookie);

    // A stranger's visit sets nothing.
    let res = server.http.get(server.url(&path)).send().await.unwrap();
    assert_eq!(renewed(res.headers()), None);
    server.stop().await;
}
