use std::path::Path;

#[test]
fn the_frontend_types_match_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(mma_bindings::PATH);
    let fresh = mma_bindings::render();
    if std::env::var_os("UPDATE_BINDINGS").is_some() {
        std::fs::write(&path, &fresh).unwrap();
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        committed == fresh,
        "{} is out of date: run `UPDATE_BINDINGS=1 cargo test -p mma-bindings`",
        path.display()
    );
}
