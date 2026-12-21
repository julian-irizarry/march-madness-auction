# CLAUDE.md

## Project Overview

March Madness Auction -- a real-time auction game where players bid on NCAA tournament teams via WebSockets. Frontend is React/Vite, backend is a Rust workspace (axum, SQLite).

## Architecture

- **Frontend:** React 19 + TypeScript + Vite, plain CSS. SPA with react-router-dom. Talks to the backend over REST and WebSockets on its own origin, under `/api`.
- **Backend:** `backend/`, a Cargo workspace. `mma-server` runs one task per live game and stores every event in SQLite (`STATE_DIR/mma.sqlite3`) before broadcasting it.
- **Container:** one image. `mma-server` answers `/api` and serves the built frontend (from `FRONTEND_DIR`) for every other path.
- **Hosting:** the homelab k3s cluster. The Kubernetes manifests live in the separate nix-homelab repo, which pins the image tag.
- **Build system:** Nix flakes for dev environment, run targets, and the image (no Dockerfiles).

## Key Patterns

- `nix develop` provides all dev tooling (Rust, Node, process-compose, treefmt)
- `nix run .#dev` compiles the server, then starts frontend + backend via process-compose; Vite proxies `/api` (including WebSockets) to the backend on port 8000
- `nix build .#image` produces the Docker image
- Releases: a bot comment on each PR into `main` has a checkbox; ticking it tags the merge commit (bump from the PR title: `feat:` minor, `type!:` major, else patch), then builds and pushes `ghcr.io/julian-irizarry/march-madness-auction:<tag>`. Pushing a `v*.*.*` tag by hand also releases. Logic in `.github/scripts/release.sh`.
- Tags pushed with the workflow's `GITHUB_TOKEN` don't start other workflows, so tagging and building happen in the same run.
- No CORS: production and development both serve the API on the page's origin

## Important Files

- `flake.nix` -- Central build configuration. Dev shell, run targets, packages.
- `nix/image.nix` -- Frontend build and the container image.
- `nix/apps.nix` -- `nix run` targets and the process-compose config.
- `backend/core` -- The game rules: commands, events, `decide`/`apply`, scoring. No I/O.
- `backend/tournament` -- A season's games from ESPN (or a JSON file): the field, start cutoff, results and poll timing.
- `backend/server` -- The server (`mma-server`): axum routes and sockets, a task per live game (`games/`), SQLite, the tournament poller, limits.
- `backend/bindings` -- Writes `frontend/src/api/protocol.ts` from the Rust types (ts-rs, behind each crate's `ts` feature).
- `frontend/src/game/useGame.ts` -- The game socket: snapshot, events folded in order (`game/apply.ts` mirrors `backend/core/src/apply.rs`), resync, reconnect, commands as promises.
- `frontend/src/GameRoute.tsx` -- `/game/:code`: one socket, and the lobby, auction or standings page by phase.
- `frontend/src/game/teams.ts` -- The field and lots turned into the `TeamInfo`/`PlayerInfo` shapes the pages draw.
- `frontend/src/HomePage.tsx` -- Home: a menu on an old TV in a pixel-art room (`home/scene.ts` draws the room on a 480x300 canvas, dithered to one palette, shown at 3x).
- `frontend/src/LobbyPage.tsx` -- The lobby: a séance circle of candles on center court, one per player, up to 16 (`lobby/scene.ts` draws it with the same engine, `home/pixels.ts`; `lobby/seats.ts` says who sits where). Kicks and leaving play their animation before the command goes out; the start goes out at once. After a start the candles flare, then count down to black (`START_COUNTDOWN_MS`, the auction's `starting` lot state) until the first lot opens, the same moment for everyone; the auction then opens on the championship before the light walks to the first region.
- `frontend/src/StandingsPage.tsx` -- A drafted game: the bracket chalked on a dark wall with a magnifying glass, candles per player, a heart monitor and a ledger (`standings/scene.ts`, `standings/wall.ts`); pulling the lamp chain shows the same numbers as a plain page (`standings/LitView.tsx`). Everything is derived in `standings/model.ts`.
- `frontend/src/GamePage.tsx` -- Main game UI with bidding interface, on the auction board (`auction/Board.tsx`). STATS in the top bar unfolds live numbers (`auction/stats.ts`). A page that watched the auction end plays the ending (`auction/Finale.tsx`) before the standings: the overlays leave, the light sweeps each region and settles on the championship, the auctioneer creeps in the dark, then GAME OVER and the draft's awards (`auction/awards.ts`).
- `frontend/src/TourRoute.tsx` -- How to play's `/how/:step`: the lobby, auction and standings pages fed sample games cut from `standings/sample-2026.json` (`tour/samples.ts`), with commands answered in the browser and the clock stopped.

## Commands

```bash
nix develop              # Enter dev shell
nix run .#dev            # Start frontend + backend locally
nix run .#frontend       # Start frontend only
nix run .#backend        # Start the Rust server only (calendar season, state in .dev/)
nix build .#image        # Build the Docker image
nix fmt                  # Format all code (treefmt)
nix flake check          # Formatting, TypeScript, build, Vitest, clippy and cargo test
cd frontend && npm test  # Vitest only
cd backend && cargo test # Rust tests only (in nix develop)
```

## Things to Know

- Run a single replica: live games and their sockets live in one process.
- `GET /api/health` is the liveness/readiness endpoint.
- The frontend's npm packages come from `package-lock.json` through `importNpmLock`, so there is no hash to update. `frontend/.npmrc` sets `legacy-peer-deps` for every npm run.
- Rust crates are pinned by `backend/Cargo.lock`; Nix builds read it through `importCargoLock`, so there is no hash to update. Nix builds link nixpkgs' SQLite (cargoSetupHook sets `LIBSQLITE3_SYS_USE_PKG_CONFIG`); plain cargo builds use the bundled copy.
- Frontend tests use Vitest with jsdom (`vite.config.ts`); TypeScript skips `*.test.tsx`.
- CI (`.github/workflows/ci.yml`): "Build and test" runs `nix flake check` and builds the image; "Vulnerabilities" scans the image with Trivy (accepted findings in `.trivyignore.yaml`, each with an expiry; it reads the crates compiled into `mma-server` because nixpkgs builds with cargo-auditable), runs `npm audit`, and `cargo deny check` in `backend/` (`deny.toml`: RustSec advisories, a permissive-license allowlist, crates.io only). `codeql.yml` runs CodeQL for actions, javascript-typescript and rust: GitHub's default setup can't do Rust, so it must stay off or the uploads are rejected. Dependabot updates npm and Actions weekly and Rust crates monthly (one grouped PR); `update-flake-lock.yml` bumps flake.lock monthly.
- GitHub blocks `pull_request_target` on public repositories, so workflows use `pull_request`; fork PRs get a read-only token.
- Design notes are in the untracked `docs/redesign/`. `backend/core` holds the rules: a game is its events applied in order, lots are round-of-64 bracket slots (15 and 16 seeds bundled), scoring is +1 per win by default. Bids are counted per player and per sale (with the last player the buyer outbid) as events apply; a game saved before counting began counts from its last snapshot. The flake's `rust` check runs clippy and the tests offline; `packages.server` builds the binary the image runs.
- After changing a type the frontend sees, run `UPDATE_BINDINGS=1 cargo test -p mma-bindings` in `backend/`: the test fails while `protocol.ts` is stale, and treefmt leaves that file alone. Screens draw only from server state, so a bid shows when its event arrives, the same for everyone. The protocol is in `backend/server/src/protocol.rs`: the socket sends a `snapshot`, then numbered `event`s, plus an `ack` or `reject` per command; drafted games get `season` messages as results arrive. Joining and creating go over HTTP because they set the per-game `mma` cookie (path `/api/games/<code>`, HttpOnly, SameSite=Strict, 60 days). Every visit with a valid cookie (the game lookup, the socket handshake, joining again) sends it back with a fresh lifetime, so a seat lasts while it's visited. Each lobby or auction is one task that saves events to SQLite before broadcasting; on boot running auctions resume with a fresh clock. Environment: `PORT`, `STATE_DIR` (database `mma.sqlite3`), `FRONTEND_DIR`, and `MMA_SEASON`, `MMA_IGNORE_CUTOFF`, `MMA_INSECURE_COOKIE`, `MMA_CLIENT_IP_HEADER`, `MMA_ALLOWED_ORIGINS`, `MMA_SOURCE` (see `config.rs` and `main.rs`). Practice games (`practice: true` on create) use the season before the current one, which the poller fetches until it's complete: they ignore the cutoff, and every result scores whenever it was played. To try it on the 2026 season: `MMA_SEASON=2026 MMA_IGNORE_CUTOFF=1 MMA_INSECURE_COOKIE=1 cargo run -p mma-server` in `backend/`. Its tests run a real server on loopback with a hand-moved clock (`Clock::Manual`).
- Tournament data comes from ESPN's public scoreboard: `dates=<year>&seasontype=3&groups=100&limit=200` returns the whole season in one request, with placeholders (team id -1) before Selection Sunday. The NCAA's own `data.ncaa.com/casablanca` scoreboard has nothing for 2026. Tests use trimmed real seasons in `backend/tournament/tests/fixtures`; `cargo run -p mma-tournament --example season -- <year>` fetches one live.
- Domain is `marchmadnessauction.com`, served through a Cloudflare Tunnel into the cluster.
- In production set `MMA_CLIENT_IP_HEADER=CF-Connecting-IP` (Cloudflare Tunnel) so rate limits see visitors, not the tunnel, and keep `/data` on a persistent volume.
- Formatting uses treefmt-nix (rustfmt, prettier, nixfmt). Pre-commit hooks install automatically via `nix develop`.
