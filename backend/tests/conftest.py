import os
import tempfile
from pathlib import Path
from unittest import mock

import pytest

# The app reads these and calls the NCAA API when imported, so set them up first.
_state_dir = tempfile.mkdtemp()
_frontend_dir = tempfile.mkdtemp()
Path(_frontend_dir, "index.html").write_text("<!doctype html><title>app</title>")
os.environ["STATE_DIR"] = _state_dir
os.environ["FRONTEND_DIR"] = _frontend_dir


def _team(short: str, seed: int, winner: bool = False) -> dict:
    return {
        "names": {"short": short, "seo": short.lower()},
        "seed": seed,
        "winner": winner,
    }


SCOREBOARD = {
    "games": [
        {
            "game": {
                "away": _team("Duke", 1, winner=True),
                "home": _team("Siena", 16),
                "bracketRegion": "East",
                "bracketRound": "First Round",
                "startDate": "03-20-2025",
            }
        },
        {
            "game": {
                "away": _team("Iowa St.", 3),
                "home": _team("Lipscomb", 14, winner=True),
                "bracketRegion": "South",
                "bracketRound": "First Round",
                "startDate": "03-20-2025",
            }
        },
    ]
}


def _fake_get(url, *args, **kwargs):
    response = mock.Mock(status_code=200)
    response.json.return_value = SCOREBOARD
    return response


mock.patch("requests.get", _fake_get).start()


@pytest.fixture
def state_dir() -> Path:
    return Path(_state_dir)


@pytest.fixture
def client():
    from app.api import app
    from fastapi.testclient import TestClient

    with TestClient(app) as c:
        yield c
