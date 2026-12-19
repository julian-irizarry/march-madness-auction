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

        pythonEnv = pkgs.python312.withPackages (
          ps: with ps; [
            fastapi
            uvicorn
            requests
            pydantic
            python-dotenv
            sqlalchemy
            websockets
          ]
        );

        app = import ./nix/image.nix {
          inherit pkgs pythonEnv;
          frontendSrc = ./frontend;
          backendSrc = ./backend;
        };

        apps = import ./nix/apps.nix { inherit pkgs pythonEnv; };
      in
      {
        devShells.default = pkgs.mkShell {
          inherit (gitHooksCheck) shellHook;
          buildInputs = [
            pythonEnv
            pkgs.nodejs_20
            pkgs.nodePackages.npm
            pkgs.process-compose
            treefmtEval.config.build.wrapper
          ]
          ++ gitHooksCheck.enabledPackages;
        };

        formatter = treefmtEval.config.build.wrapper;

        checks = {
          formatting = treefmtEval.config.build.check self;
          git-hooks = gitHooksCheck;
        };

        inherit apps;

        packages = {
          inherit (app) frontend backend image;
          default = app.image;
        };
      }
    );
}
