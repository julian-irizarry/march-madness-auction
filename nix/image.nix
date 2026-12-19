{
  pkgs,
  server,
  frontendSrc,
}:
let
  frontend = pkgs.buildNpmPackage {
    pname = "march-madness-frontend";
    version = "0.1.0";
    src = frontendSrc;
    # Reads package-lock.json directly, so lockfile updates need no hash here.
    npmDeps = pkgs.importNpmLock { npmRoot = frontendSrc; };
    npmConfigHook = pkgs.importNpmLock.npmConfigHook;
    doCheck = true;
    checkPhase = ''
      runHook preCheck
      npm test
      runHook postCheck
    '';
    installPhase = ''
      runHook preInstall
      cp -r dist $out
      runHook postInstall
    '';
  };
in
{
  inherit frontend;

  # One container: the Rust server answers /api and serves the built frontend.
  image = pkgs.dockerTools.buildLayeredImage {
    name = "march-madness-auction";
    tag = "latest";
    contents = [ pkgs.fakeNss ];
    extraCommands = "mkdir -m 1777 tmp data";
    config = {
      Cmd = [ "${server}/bin/mma-server" ];
      User = "65534:65534";
      Env = [
        "FRONTEND_DIR=${frontend}"
        "STATE_DIR=/data"
      ];
      ExposedPorts."8000/tcp" = { };
      Volumes."/data" = { };
    };
  };
}
