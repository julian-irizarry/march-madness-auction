# March Madness Auction

A real-time auction game for March Madness brackets. Players join a game, bid on NCAA tournament teams, and track their portfolio's performance as the tournament progresses.

## Prerequisites

- [Nix](https://nixos.org/download/) with flakes enabled

That's it. Nix provides Python, Node, and all other tooling.

## Local Development

Enter the dev shell:

```bash
nix develop
```

Start both frontend and backend:

```bash
nix run .#dev
```

This launches [process-compose](https://github.com/F1bonacc1/process-compose), which runs the Vite dev server (port 3000, proxying `/api` to the backend) and Uvicorn (port 8000) together with a TUI for log output.

To run services individually:

```bash
nix run .#frontend   # Vite dev server on port 3000
nix run .#backend    # Uvicorn on port 8000
```

### Formatting and linting

Formatting is managed by [treefmt-nix](https://github.com/numtide/treefmt-nix) (black, isort, prettier, nixfmt, rustfmt). Pre-commit hooks are installed automatically when you enter the dev shell via `nix develop`.

To format the entire project manually:

```bash
nix fmt
```

### Tests

```bash
nix flake check            # everything CI's "Build and test" runs
cd frontend && npm test    # Vitest
cd backend && pytest       # pytest
```

## Continuous Integration

- **Build and test** runs on every pull request and push to `main`: formatting, TypeScript, the Vite build, Vitest, pytest, and the image build.
- **Vulnerabilities** scans the image's Python packages with Trivy and the npm packages with `npm audit`, on pull requests and weekly. Accepted findings live in `.trivyignore.yaml`, each with an expiry date.
- **PR title** warns when a title isn't [Conventional Commits](https://www.conventionalcommits.org) style; it never fails.
- Dependabot opens weekly updates for npm packages and GitHub Actions. Python packages come from nixpkgs, which `update-flake-lock.yml` bumps monthly (close and reopen its pull request to run CI).

## Building the Image

One image holds both halves: FastAPI serves the API under `/api` and the built frontend everywhere else. It's built with Nix (no Dockerfiles):

```bash
nix build .#image
docker load < result
docker run -p 8000:8000 -v mma-data:/data march-madness-auction:latest
```

Game state is kept in `/data`, so mount a volume there.

## Deployment

The app runs on a homelab k3s cluster and is served at `mmauctiongame.com` through a Cloudflare Tunnel. The Kubernetes manifests live in the cluster's own repo, which pins the image tag.

1. Title pull requests in [Conventional Commits](https://www.conventionalcommits.org) style: `feat:` releases a minor version, `fix:`/`chore:`/anything else a patch, and `type!:` a major.
2. A bot comments on each pull request into `main` with the version it would release and a **Release** checkbox. Tick it before merging to release on merge, or after merging to release right away.
3. The workflow tags the merge commit, builds the image with Nix, pushes `ghcr.io/julian-irizarry/march-madness-auction:<tag>`, writes a GitHub release, and updates the comment. Pushing a `v*.*.*` tag by hand does the same.
4. Bump the tag in the cluster repo and deploy it

## Project Structure

```
flake.nix                  # Nix flake entry point
nix/
  apps.nix                 # Run targets + process-compose config
  image.nix                # Frontend build and the container image
  treefmt.nix              # Formatter/linter config
frontend/                  # React/TypeScript/Vite, Vitest tests next to the pages
backend/                   # Python/FastAPI
  tests/                   # pytest
.trivyignore.yaml          # Accepted image findings, each with an expiry
.github/
  dependabot.yml           # Weekly npm and Actions updates
  scripts/release.sh       # Release bot: version bump and comment logic
  workflows/
    ci.yml                 # Build and test, vulnerability scans
    pr-title.yml           # Warns on non-conventional PR titles
    release.yml            # Release checkbox bot: tag, build and push the image
    update-flake-lock.yml  # Monthly nixpkgs bump
```
