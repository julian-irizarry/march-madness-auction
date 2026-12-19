import pytest
from starlette.websockets import WebSocketDisconnect


def create(client, player="Ana") -> str:
    r = client.post("/api/create-game/", json={"player": player})
    assert r.status_code == 200
    return r.json()["id"]


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_create_sets_session(client, state_dir):
    game = create(client)
    me = client.get("/api/rejoin/").json()
    assert me == {
        "gameId": game,
        "playerName": "Ana",
        "isCreator": True,
        "phase": "lobby",
    }
    assert (state_dir / "game_state.pkl").exists()
    assert (state_dir / "session_state.pkl").exists()


def test_rejoin_without_session(client):
    client.cookies.clear()
    assert client.get("/api/rejoin/").status_code == 401


def test_join(client):
    game = create(client)
    client.cookies.clear()

    assert (
        client.post(
            "/api/join-game/", json={"gameId": game, "player": "Ben"}
        ).status_code
        == 200
    )
    # The same cookie may rejoin under the same name; anyone else is refused.
    assert (
        client.post(
            "/api/join-game/", json={"gameId": game, "player": "Ben"}
        ).status_code
        == 200
    )
    client.cookies.clear()
    r = client.post("/api/join-game/", json={"gameId": game, "player": "Ben"})
    assert r.status_code == 400


def test_join_unknown_game(client):
    r = client.post("/api/join-game/", json={"gameId": "NOPE00", "player": "Ben"})
    assert r.status_code == 404


def test_teams_come_from_the_scoreboard(client):
    from app.api import gameTracker

    seeds = [t.seed for t in gameTracker.teams_master.values()]
    assert sorted(gameTracker.teams_master) == [
        "Duke",
        "Iowa St.",
        "Lipscomb",
        "Siena",
    ]
    assert seeds == sorted(seeds)


def test_bid(client):
    from app.api import gameTracker

    game = create(client)
    team = gameTracker.games[game].currentTeam.shortName
    r = client.post(
        "/api/bid/", json={"gameId": game, "player": "Ana", "bid": 5, "team": team}
    )
    assert r.status_code == 200
    assert gameTracker.get_current_bid(game) == 5
    assert gameTracker.get_current_bidder(game) == "Ana"


def test_websocket_sends_players(client):
    game = create(client)
    with client.websocket_connect(f"/api/ws/{game}") as ws:
        assert "Ana" in ws.receive_json()["players"]


def test_websocket_unknown_game(client):
    with pytest.raises(WebSocketDisconnect) as closed:
        with client.websocket_connect("/api/ws/NOPE00") as ws:
            ws.receive_json()
    assert closed.value.code == 4000


@pytest.mark.parametrize("path", ["/", "/lobby", "/game/ABC123"])
def test_frontend_routes_get_the_app(client, path):
    r = client.get(path)
    assert r.status_code == 200
    assert "<title>app</title>" in r.text


def test_unknown_api_route_is_not_the_app(client):
    assert client.post("/api/nope/", json={}).status_code in (404, 405)
