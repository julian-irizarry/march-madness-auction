# March Madness Auction

A real-time auction game for March Madness. Before the tournament starts, friends on a call join a game and bid on the bracket's teams; once it tips off, every win scores a point for whoever owns the team, and the standings update as games finish.

## Prerequisites

- [Nix](https://nixos.org/download/) with flakes enabled

That's it. Nix provides Rust, Node, and all other tooling.

## Local Development

Enter the dev shell:

```bash
nix develop
```

Start both frontend and backend:

```bash
nix run .#dev
```

This compiles the server, then launches [process-compose](https://github.com/F1bonacc1/process-compose), which runs the Vite dev server (http://localhost:3000, proxying `/api` to the backend) and the Rust server (port 8000) together with a TUI for log output. The server plays the 2026 season with game starts allowed after tip-off, and keeps its database in `.dev/`.

To run services individually:

```bash
nix run .#frontend   # Vite dev server on port 3000
nix run .#backend    # Rust server on port 8000
```

### Formatting and linting

Formatting is managed by [treefmt-nix](https://github.com/numtide/treefmt-nix) (rustfmt, prettier, nixfmt). Pre-commit hooks are installed automatically when you enter the dev shell via `nix develop`.

To format the entire project manually:

```bash
nix fmt
```

### Tests

```bash
nix flake check            # everything CI's "Build and test" runs
cd frontend && npm test    # Vitest
cd backend && cargo test   # Rust
```

## Continuous Integration

- **Build and test** runs on every pull request and push to `main`: formatting, TypeScript, the Vite build, Vitest, clippy, the Rust tests, and the image build.
- **Vulnerabilities** scans the image with Trivy (including the crates compiled into the server), the npm packages with `npm audit`, and the Rust crates with `cargo deny` (RustSec advisories, licenses, sources; `backend/deny.toml`), on pull requests and weekly. Accepted image findings live in `.trivyignore.yaml`, each with an expiry date.
- **CodeQL** analyzes the Actions workflows, the TypeScript and the Rust, on pull requests and weekly. It's a workflow rather than GitHub's default setup, which can't scan Rust.
- **PR title** warns when a title isn't [Conventional Commits](https://www.conventionalcommits.org) style; it never fails.
- Dependabot opens weekly updates for npm packages and GitHub Actions, and one grouped PR a month for Rust crates (security fixes come right away). nixpkgs is bumped monthly by `update-flake-lock.yml` (close and reopen its pull request to run CI).

## Building the Image

One image holds both halves: the Rust server answers `/api` and serves the built frontend everywhere else. It's built with Nix (no Dockerfiles):

```bash
nix build .#image
docker load < result
docker run -p 8000:8000 -v mma-data:/data march-madness-auction:latest
```

Games are kept in a SQLite database in `/data`, so mount a volume there. Behind a proxy, set `MMA_CLIENT_IP_HEADER` to the header carrying the client's address (`CF-Connecting-IP` behind Cloudflare) so rate limits apply per visitor.

## Deployment

The app runs on a homelab k3s cluster and is served at `marchmadnessauction.com` through a Cloudflare Tunnel. The Kubernetes manifests live in the cluster's own repo, which pins the image tag.

1. Title pull requests in [Conventional Commits](https://www.conventionalcommits.org) style: `feat:` releases a minor version, `fix:`/`chore:`/anything else a patch, and `type!:` a major.
2. A bot comments on each pull request into `main` with the version it would release and a **Release** checkbox. Tick it before merging to release on merge, or after merging to release right away.
3. The workflow tags the merge commit, builds the image with Nix, pushes `ghcr.io/julian-irizarry/march-madness-auction:<tag>`, writes a GitHub release, and updates the comment. Pushing a `v*.*.*` tag by hand does the same.
4. Bump the tag in the cluster repo and deploy it

## How It Works

A game is a list of events. The server checks each command against the rules
(`decide`), saves the events it causes, then sends them to every browser in order.
Each browser folds them into its own copy of the game (`apply`), so everyone on the
call sees the same thing at the same moment. After the auction, the server follows
the real tournament on ESPN's scoreboard and pushes new standings as games finish.

```
browser ──HTTP: create, join (sets the seat cookie)──▶ server
browser ◀─WebSocket: snapshot, then numbered events── server ──▶ SQLite
browser ──WebSocket: bid, start, pause, kick ...────▶ server ◀── ESPN scoreboard
```

## Project Structure

```
frontend/                     React + TypeScript + Vite
  src/api/                    HTTP calls, and protocol.ts (generated from the Rust types)
  src/game/                   useGame (the socket), apply.ts, and turning games into page data
  src/*Page.tsx               Home, lobby, auction and standings pages
backend/                      Rust workspace
  core/                       The rules, with no I/O. Read in this order:
    model.rs                    the field, lots and settings
    game.rs                     a game's state
    command.rs, event.rs        what's asked, and what happened
    decide.rs, apply.rs         the rules, and how events change a game
    scoring.rs                  standings from ownership and results
  tournament/                 A season's games from ESPN: the field, tip-off and results
  server/                     The binary (mma-server)
    main.rs, lib.rs             startup, routes and background jobs
    http.rs, ws.rs              requests and sockets
    protocol.rs                 every message the browser sends or receives
    games/                      one task per running game, and the registry that finds them
    store.rs                    SQLite: events, snapshots, sessions, results
    seasons.rs                  keeps the tournament current
    limits.rs, code.rs          rate limits; game codes and seat tokens
  bindings/                   Writes frontend/src/api/protocol.ts from the Rust types
  deny.toml                   cargo-deny: advisories, allowed licenses, crate sources
flake.nix                     Nix flake entry point
nix/
  apps.nix                    Run targets + process-compose config
  image.nix                   Frontend build and the container image
  treefmt.nix                 Formatter config
.trivyignore.yaml             Accepted image findings, each with an expiry
.github/
  dependabot.yml              Weekly npm and Actions updates, monthly Rust crates
  scripts/release.sh          Release bot: version bump and comment logic
  workflows/
    ci.yml                    Build and test, vulnerability scans
    codeql.yml                CodeQL for Actions, TypeScript and Rust
    pr-title.yml              Warns on non-conventional PR titles
    release.yml               Release checkbox bot: tag, build and push the image
    update-flake-lock.yml     Monthly nixpkgs bump
```

Each crate's `lib.rs` opens with a summary of what it does. When you change a type the
frontend uses, run `UPDATE_BINDINGS=1 cargo test -p mma-bindings` in `backend/`; the
test fails while `protocol.ts` is out of date.
