{ pkgs, lib, ... }:
{
  projectRootFile = "flake.nix";

  # Rust
  programs.rustfmt.enable = true;

  # JS/TS
  programs.prettier = {
    enable = true;
    includes = [
      "*.ts"
      "*.tsx"
      "*.js"
      "*.jsx"
      "*.json"
    ];
    excludes = [
      "frontend/node_modules/**"
      "package-lock.json"
      # Real API responses, kept minified as fetched.
      "backend/*/tests/fixtures/**"
      # Written by backend/bindings, which checks it byte for byte.
      "frontend/src/api/protocol.ts"
    ];
  };

  # Nix
  programs.nixfmt.enable = true;
}
