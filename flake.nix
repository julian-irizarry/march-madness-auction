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

        # The Rust workspace, built against the crates pinned in backend/Cargo.lock.
        rust = {
          cargoLock.lockFile = ./backend/Cargo.lock;
          nativeBuildInputs = [ pkgs.pkg-config ];
          # cargoSetupHook makes libsqlite3-sys link nixpkgs' SQLite instead of its bundled copy.
          buildInputs = [ pkgs.sqlite ];
        };

        server = pkgs.rustPlatform.buildRustPackage (
          rust
          // {
            pname = "mma-server";
            version = "0.1.0";
            src = ./backend;
            cargoBuildFlags = [
              "-p"
              "mma-server"
            ];
            # The rust check runs the tests.
            doCheck = false;
          }
        );

        app = import ./nix/image.nix {
          inherit pkgs server;
          frontendSrc = ./frontend;
        };

        apps = import ./nix/apps.nix { inherit pkgs; };

        # Clippy and every test, offline. bindings checks the generated TypeScript is current.
        rustCheck = pkgs.stdenv.mkDerivation {
          name = "rust-check";
          src = pkgs.lib.fileset.toSource {
            root = ./.;
            fileset = pkgs.lib.fileset.unions [
              ./backend
              ./frontend/src/api/protocol.ts
            ];
          };
          cargoRoot = "backend";
          cargoDeps = pkgs.rustPlatform.importCargoLock rust.cargoLock;
          nativeBuildInputs =
            with pkgs;
            [
              rustPlatform.cargoSetupHook
              cargo
              rustc
              clippy
            ]
            ++ rust.nativeBuildInputs;
          inherit (rust) buildInputs;
          buildPhase = ''
            cd backend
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
          rust = rustCheck;
        };

        inherit apps;

        packages = {
          inherit server;
          inherit (app) frontend image;
          default = app.image;
        };
      }
    );
}
