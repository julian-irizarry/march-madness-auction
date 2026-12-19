{
  description = "March Madness Auction";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    treefmt-nix.url = "github:numtide/treefmt-nix";
    git-hooks.url = "github:cachix/git-hooks.nix";
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
      treefmt-nix,
      git-hooks,
    }:
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = import nixpkgs { inherit system; };

        treefmtEval = treefmt-nix.lib.evalModule pkgs ./nix/treefmt.nix;

        gitHooksCheck = git-hooks.lib.${system}.run {
          src = ./.;
          hooks = {
            treefmt = {
              enable = true;
              package = treefmtEval.config.build.wrapper;
            };
          };
        };

        # The backend's Python dependencies come from nixpkgs, pinned by flake.lock.
        pythonDeps =
          ps: with ps; [
            fastapi
            uvicorn
            requests
            pydantic
            python-dotenv
            sqlalchemy
            websockets
          ];
        pythonEnv = pkgs.python3.withPackages pythonDeps;
        pythonTestEnv = pkgs.python3.withPackages (
          ps:
          pythonDeps ps
          ++ [
            ps.pytest
            ps.httpx
          ]
        );

        app = import ./nix/image.nix {
          inherit pkgs pythonEnv;
          frontendSrc = ./frontend;
          backendSrc = ./backend;
        };

        apps = import ./nix/apps.nix { inherit pkgs; };

        # The Rust workspace (crates/), offline against the crates pinned in Cargo.lock.
        rustSrc = pkgs.lib.fileset.toSource {
          root = ./.;
          fileset = pkgs.lib.fileset.unions [
            ./Cargo.toml
            ./Cargo.lock
            ./crates
            # crates/bindings checks the generated TypeScript is current.
            ./frontend/src/api/protocol.ts
          ];
        };
        rustCheck = pkgs.stdenv.mkDerivation {
          name = "rust-check";
          src = rustSrc;
          cargoDeps = pkgs.rustPlatform.importCargoLock { lockFile = ./Cargo.lock; };
          nativeBuildInputs = with pkgs; [
            rustPlatform.cargoSetupHook
            cargo
            rustc
            clippy
            pkg-config
          ];
          # cargoSetupHook makes libsqlite3-sys link nixpkgs' SQLite instead of its bundled copy.
          buildInputs = [ pkgs.sqlite ];
          buildPhase = ''
            cargo clippy --all-targets --offline -- -D warnings
            cargo test --offline
          '';
          installPhase = "touch $out";
        };
      in
      {
        devShells.default = pkgs.mkShell {
          inherit (gitHooksCheck) shellHook;
          buildInputs = [
            pythonTestEnv
            pkgs.nodejs
            pkgs.process-compose
            pkgs.cargo
            pkgs.rustc
            pkgs.clippy
            pkgs.rustfmt
            pkgs.rust-analyzer
            treefmtEval.config.build.wrapper
          ]
          ++ gitHooksCheck.enabledPackages;
        };

        formatter = treefmtEval.config.build.wrapper;

        checks = {
          formatting = treefmtEval.config.build.check self;
          git-hooks = gitHooksCheck;
          # Builds the frontend: TypeScript, the Vite build and the Vitest tests.
          inherit (app) frontend;
          # Clippy and the tests for crates/.
          rust = rustCheck;
          backend-tests = pkgs.runCommand "backend-tests" { nativeBuildInputs = [ pythonTestEnv ]; } ''
            cp -r ${./backend} backend && chmod -R u+w backend && cd backend
            python -m pytest -q -p no:cacheprovider
            touch $out
          '';
        };

        inherit apps;

        packages = {
          inherit (app) frontend backend image;
          default = app.image;
        };
      }
    );
}
