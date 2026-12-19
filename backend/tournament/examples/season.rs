//! Fetches a season from ESPN and prints what the auction would see:
//! `cargo run -p mma-tournament --example season -- 2026`

use mma_tournament::{ESPN_BASE, Espn, Source, Tournament};

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let year: i32 = std::env::args()
        .nth(1)
        .ok_or("usage: season <year>")?
        .parse()?;
    let mut t = Tournament::new(year);
    t.update(Espn::new(ESPN_BASE)?.season(year).await?);
    println!(
        "{year}: {} games, {} results",
        t.matches.len(),
        t.results().len()
    );
    match t.field() {
        Some(field) => {
            println!(
                "field: {} lines, {} lots",
                field.slots.len(),
                field.lots().len()
            );
            for slot in field.slots.iter().filter(|s| s.teams.len() > 1) {
                let names: Vec<&str> = slot.teams.iter().filter_map(|id| t.team_name(id)).collect();
                println!("  {} {}: {}", slot.region, slot.seed, names.join(" / "));
            }
        }
        None => println!("field: not set yet"),
    }
    println!("cutoff: {:?}, over: {}", t.cutoff(), t.is_over());
    Ok(())
}
