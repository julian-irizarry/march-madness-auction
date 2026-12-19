{ pkgs }:
let
  rustPath = pkgs.lib.makeBinPath [
    pkgs.cargo
    pkgs.rustc
    pkgs.stdenv.cc
  ];

  # The Rust server on last season, which has a field and results, with game starts
  # allowed after tip-off and a cookie that works over plain http.
  backendApp = pkgs.writeShellScriptBin "run-backend" ''
    REPO_ROOT="''${FLAKE_ROOT:-$(${pkgs.git}/bin/git rev-parse --show-toplevel)}"
    cd "$REPO_ROOT/backend"
    export PATH=${rustPath}:$PATH
    mkdir -p "$REPO_ROOT/.dev"
    export STATE_DIR="''${STATE_DIR:-$REPO_ROOT/.dev}"
    export MMA_SEASON="''${MMA_SEASON:-2026}"
    export MMA_IGNORE_CUTOFF="''${MMA_IGNORE_CUTOFF:-1}"
    export MMA_INSECURE_COOKIE=1
    exec cargo run --release -p mma-server
  '';

  processComposeConfig = (pkgs.formats.yaml { }).generate "process-compose.yaml" {
    version = "0.5";
    processes = {
      backend = {
        command = "${backendApp}/bin/run-backend";
        readiness_probe = {
          http_get = {
            host = "127.0.0.1";
            port = 8000;
            path = "/api/health";
          };
          initial_delay_seconds = 2;
          period_seconds = 5;
        };
      };
      frontend = {
        command = "${pkgs.nodejs}/bin/npm install && ${pkgs.nodejs}/bin/npm run dev";
        working_dir = "./frontend";
      };
    };
  };

  frontendApp = pkgs.writeShellScriptBin "run-frontend" ''
    REPO_ROOT="''${FLAKE_ROOT:-$(${pkgs.git}/bin/git rev-parse --show-toplevel)}"
    cd "$REPO_ROOT/frontend"
    ${pkgs.nodejs}/bin/npm install
    ${pkgs.nodejs}/bin/npm run dev
  '';

  devApp = pkgs.writeShellScriptBin "run-dev" ''
    REPO_ROOT="''${FLAKE_ROOT:-$(${pkgs.git}/bin/git rev-parse --show-toplevel)}"
    cd "$REPO_ROOT"
    # Compile first: the readiness probe would give up on a server still building.
    (cd backend && PATH=${rustPath}:$PATH cargo build --release -p mma-server) || exit 1
    ${pkgs.process-compose}/bin/process-compose up -f ${processComposeConfig}
  '';
in
{
  frontend = {
    type = "app";
    program = "${frontendApp}/bin/run-frontend";
  };
  backend = {
    type = "app";
    program = "${backendApp}/bin/run-backend";
  };
  dev = {
    type = "app";
    program = "${devApp}/bin/run-dev";
  };
  default = {
    type = "app";
    program = "${devApp}/bin/run-dev";
  };
}
