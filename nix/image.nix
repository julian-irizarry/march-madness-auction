{
  pkgs,
  pythonEnv,
  frontendSrc,
  backendSrc,
}:
let
  frontend = pkgs.buildNpmPackage {
    pname = "march-madness-frontend";
    version = "0.1.0";
    src = frontendSrc;
    npmDepsHash = "sha256-fRPYGR0dgs9LRx5zyriya06LEXtlAXt5EI5mNzekAOw=";
    npmDepsFetcherVersion = 2;
    makeCacheWritable = true;
    npmFlags = [ "--legacy-peer-deps" ];
    installPhase = ''
      runHook preInstall
      cp -r dist $out
      runHook postInstall
    '';
  };

  backend = pkgs.runCommand "march-madness-backend" { } ''
    mkdir -p $out/app
    cp -r ${backendSrc}/* $out/app/
  '';
in
{
  inherit frontend backend;

  # One container: FastAPI serves the API under /api and the built frontend.
  image = pkgs.dockerTools.buildLayeredImage {
    name = "march-madness-auction";
    tag = "latest";
    contents = [
      pkgs.fakeNss
      backend
    ];
    extraCommands = "mkdir -m 1777 tmp data";
    config = {
      Cmd = [
        "${pythonEnv}/bin/uvicorn"
        "app.api:app"
        "--host"
        "0.0.0.0"
        "--port"
        "8000"
      ];
      User = "65534:65534";
      WorkingDir = "/app";
      Env = [
        "FRONTEND_DIR=${frontend}"
        "STATE_DIR=/data"
      ];
      ExposedPorts."8000/tcp" = { };
      Volumes."/data" = { };
    };
  };
}
