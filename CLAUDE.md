# CLAUDE.md

## Project Overview

March Madness Auction -- a real-time auction game where players bid on NCAA tournament teams via WebSockets. Frontend is React/Vite, backend is Python/FastAPI (planned migration to Rust).

## Architecture

- **Frontend:** React 18 + TypeScript + Vite + Material UI. SPA with react-router-dom. Talks to the backend over REST and WebSockets on its own origin, under `/api`.
- **Backend:** FastAPI with WebSocket connections for real-time bidding. State is stored in-memory with pickle file persistence in `STATE_DIR`. No database.
- **Container:** one image. FastAPI serves the API under `/api` and the built frontend (from `FRONTEND_DIR`) for every other path.
- **Hosting:** the homelab k3s cluster. The Kubernetes manifests live in the separate nix-homelab repo, which pins the image tag.
- **Build system:** Nix flakes for dev environment, run targets, and the image (no Dockerfiles).

## Key Patterns

- `nix develop` provides all dev tooling (Python with pytest, Node, process-compose, treefmt)
- `nix run .#dev` starts frontend + backend locally via process-compose; Vite proxies `/api` (including WebSockets) to the backend on port 8000
- `nix build .#image` produces the Docker image
- Releases: a bot comment on each PR into `main` has a checkbox; ticking it tags the merge commit (bump from the PR title: `feat:` minor, `type!:` major, else patch), then builds and pushes `ghcr.io/julian-irizarry/march-madness-auction:<tag>`. Pushing a `v*.*.*` tag by hand also releases. Logic in `.github/scripts/release.sh`.
- Tags pushed with the workflow's `GITHUB_TOKEN` don't start other workflows, so tagging and building happen in the same run.
- No CORS: production and development both serve the API on the page's origin

## Important Files

- `flake.nix` -- Central build configuration. Dev shell, run targets, packages.
- `nix/image.nix` -- Frontend build, backend files, and the container image.
- `nix/apps.nix` -- `nix run` targets and the process-compose config.
- `backend/app/api.py` -- All API endpoints, WebSocket handlers, and frontend serving. This is the main backend file.
- `backend/app/game_tracker.py` -- Game state management and bracket logic.
- `crates/core` -- The Rust rewrite's game rules: commands, events, `decide`/`apply`, scoring. No I/O.
- `crates/tournament` -- A season's games from ESPN (or a JSON file): the field, start cutoff, results and poll timing.
- `crates/server` -- The Rust server (`mma-server`): axum routes and sockets, a task per live game, SQLite, the tournament poller, limits.
- `crates/bindings` -- Writes `frontend/src/api/protocol.ts` from the Rust types (ts-rs, behind each crate's `ts` feature).
- `frontend/src/game/useGame.ts` -- The game socket: snapshot, events folded in order (`game/apply.ts` mirrors core's `apply`), resync, reconnect, commands as promises.
- `frontend/src/GameRoute.tsx` -- `/game/:code`: one socket, and the lobby, auction or standings page by phase.
- `frontend/src/game/teams.ts` -- The field and lots turned into the `TeamInfo`/`PlayerInfo` shapes the pages draw.
- `frontend/src/GamePage.tsx` -- Main game UI with bidding interface.

## Commands

```bash
nix develop              # Enter dev shell
nix run .#dev            # Start frontend + backend locally
nix run .#frontend       # Start frontend only
nix run .#backend        # Start the Rust server only (2026 season, state in .dev/)
nix build .#image        # Build the Docker image
nix fmt                  # Format all code (treefmt)
nix flake check          # Formatting, TypeScript, build, Vitest, pytest, clippy and cargo test
cd frontend && npm test  # Vitest only
cd backend && pytest     # pytest only (in nix develop)
```

## Things to Know

- The backend uses pickle files for persistence (`game_state.pkl`, `session_state.pkl`) in `STATE_DIR` (default `app/`, `/data` in the image). These are gitignored.
- Run a single replica: game state and WebSocket connections live in one process.
- WebSocket connections are managed per-game in `game_connections` dict in `api.py`.
- `GET /api/health` is the liveness/readiness endpoint.
- The frontend's npm packages come from `package-lock.json` through `importNpmLock`, so there is no hash to update. `frontend/.npmrc` sets `legacy-peer-deps` for every npm run.
- Python packages come from nixpkgs (`pkgs.python3` in `flake.nix`, pinned by `flake.lock`), not pip. Stay on nixpkgs' default Python: other versions aren't in the binary cache and CI would compile them.
- Backend tests (`backend/tests`) fake `requests.get`, because importing `app.api` fetches the NCAA scoreboard. They run offline in the Nix sandbox.
- Frontend tests use Vitest with jsdom (`vite.config.ts`); TypeScript skips `*.test.tsx`.
- CI (`.github/workflows/ci.yml`): "Build and test" runs `nix flake check` and builds the image; "Vulnerabilities" scans the image with Trivy (accepted findings in `.trivyignore.yaml`, each with an expiry) and runs `npm audit`. Dependabot updates npm and Actions; `update-flake-lock.yml` bumps flake.lock monthly.
- GitHub blocks `pull_request_target` on public repositories, so workflows use `pull_request`; fork PRs get a read-only token.
- The backend is being rewritten in Rust, in the Cargo workspace under `crates/` (design notes in the untracked `docs/redesign/`). `crates/core` holds the rules: a game is its events applied in order, lots are round-of-64 bracket slots (15 and 16 seeds bundled), scoring is +1 per win by default. The flake's `rust` check runs clippy and the tests offline from `Cargo.lock`. When the server replaces FastAPI, swap `pythonEnv` and the image's `Cmd`.
- The frontend speaks the Rust server's protocol, and `nix run .#dev` runs the Rust server; the image still runs FastAPI until it's swapped. After changing a type the frontend sees, run `UPDATE_BINDINGS=1 cargo test -p mma-bindings`: the test fails while `protocol.ts` is stale, and treefmt leaves that file alone. Screens draw only from server state, so a bid shows when its event arrives, the same for everyone. The protocol is in `crates/server/src/protocol.rs`: the socket sends a `snapshot`, then numbered `event`s, plus an `ack` or `reject` per command; drafted games get `season` messages as results arrive. Joining and creating go over HTTP because they set the per-game `mma` cookie (path `/api/games/<code>`, HttpOnly, SameSite=Strict). Each lobby or auction is one task that saves events to SQLite before broadcasting; on boot running auctions resume with a fresh clock. Environment: `PORT`, `STATE_DIR` (database `mma.sqlite3`), `FRONTEND_DIR`, and `MMA_SEASON`, `MMA_IGNORE_CUTOFF`, `MMA_INSECURE_COOKIE`, `MMA_CLIENT_IP_HEADER`, `MMA_ALLOWED_ORIGINS`, `MMA_SOURCE` (see `config.rs` and `main.rs`). To try it on the 2026 season: `MMA_SEASON=2026 MMA_IGNORE_CUTOFF=1 MMA_INSECURE_COOKIE=1 cargo run -p mma-server`. Its tests run a real server on loopback with a hand-moved clock (`Clock::Manual`).
- Tournament data comes from ESPN's public scoreboard: `dates=<year>&seasontype=3&groups=100&limit=200` returns the whole season in one request, with placeholders (team id -1) before Selection Sunday. The NCAA's own `data.ncaa.com/casablanca` scoreboard has nothing for 2026. Tests use trimmed real seasons in `crates/tournament/tests/fixtures`; `cargo run -p mma-tournament --example season -- <year>` fetches one live.
- Domain is `marchmadnessauction.com`, served through a Cloudflare Tunnel into the cluster.
- Formatting uses treefmt-nix (black, isort with the black profile, prettier, nixfmt). Pre-commit hooks install automatically via `nix develop`.
