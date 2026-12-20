# March Madness Auction

An auction game for March Madness, played with friends on a call. Before the
tournament starts, everyone bids on the bracket's teams. Once it tips off, every
win scores a point for the team's owner, and the standings update as games finish.

Play at [marchmadnessauction.com](https://marchmadnessauction.com).

## Development

You need [Nix](https://nixos.org/download/) with flakes; it provides everything else.

```bash
nix run .#dev     # frontend on http://localhost:3000, server on :8000
nix flake check   # formatting, lints and every test
nix fmt           # format everything
```

The frontend is in `frontend/` (React, TypeScript, Vite). The server is in `backend/`
(Rust): `core` holds the game rules, `tournament` reads results from ESPN, and
`server` runs games over WebSockets with SQLite.

Pull request titles follow [Conventional Commits](https://www.conventionalcommits.org),
which sets the version of the next release.

## Running it

```bash
nix build .#image
docker load < result
docker run -p 8000:8000 -v mma-data:/data march-madness-auction:latest
```

Games are stored in `/data`. Behind a proxy, set `MMA_CLIENT_IP_HEADER` to the header
that carries the visitor's address (for example `CF-Connecting-IP`).

## License

The code is under the [MIT License](LICENSE), except for these files, which it does not cover:

- The home page's and the lobby's artwork and soundtrack, `frontend/src/home/scene.ts`, `frontend/src/home/pixels.ts`, `frontend/src/home/icons.tsx`, `frontend/src/home/sound.ts` and `frontend/src/lobby/scene.ts`, and the images in `frontend/src/images/`: all rights reserved.
- Fonts, which keep their own licenses: Creepster, Jersey 10 and Silkscreen (SIL Open Font License 1.1, installed from npm), and the fonts in `frontend/public/fonts/` and `frontend/src/fonts/`.

Not affiliated with or endorsed by the NCAA. March Madness is a registered trademark of the NCAA.
