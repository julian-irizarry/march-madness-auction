{ pkgs, lib, ... }:
{
  projectRootFile = "flake.nix";

  # Python
  programs.black.enable = true;
  programs.isort = {
    enable = true;
    profile = "black";
  };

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
      "crates/*/tests/fixtures/**"
      # Written by crates/bindings, which checks it byte for byte.
      "frontend/src/api/protocol.ts"
    ];
  };

  # Nix
  programs.nixfmt.enable = true;
}
