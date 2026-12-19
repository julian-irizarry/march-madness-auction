//! The little calendar arithmetic the crate needs, without a date library.

use mma_core::Millis;

pub const MINUTE: Millis = 60_000;
const DAY: Millis = 24 * 60 * MINUTE;

/// Days since 1970-01-01 for a proleptic Gregorian date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Midnight UTC on March 1 of `year`.
pub fn march_first(year: i32) -> Millis {
    days_from_civil(i64::from(year), 3, 1) * DAY
}

/// Parses ESPN's `2026-03-19T19:00Z` (seconds optional, always UTC).
pub fn parse_utc(s: &str) -> Option<Millis> {
    let s = s.strip_suffix('Z')?;
    let (date, time) = s.split_once('T')?;
    let mut d = date.split('-').map(|x| x.parse::<i64>().ok());
    let (y, mo, da) = (d.next()??, d.next()??, d.next()??);
    let mut t = time.split(':').map(|x| x.parse::<i64>().ok());
    let (h, mi) = (t.next()??, t.next()??);
    let sec = t.next().flatten().unwrap_or(0);
    let valid = (1..=12).contains(&mo) && (1..=31).contains(&da) && h < 24 && mi < 60 && sec < 60;
    valid.then(|| days_from_civil(y, mo, da) * DAY + ((h * 60 + mi) * 60 + sec) * 1000)
}

/// The tournament season for a moment: the March that is coming, or the one just past
/// until the end of April.
pub fn season_for(now: Millis) -> i32 {
    let mut year = 1970 + (now / DAY / 365) as i32 + 1;
    while march_first(year) > now {
        year -= 1;
    }
    // `year` is the latest March 1 on or before now; past April, look ahead.
    if now >= march_first(year) + 61 * DAY {
        year + 1
    } else {
        year
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates() {
        assert_eq!(parse_utc("1970-01-01T00:00Z"), Some(0));
        assert_eq!(parse_utc("2026-03-19T19:00Z"), Some(1_773_946_800_000));
        assert_eq!(parse_utc("2026-03-19T19:00:30Z"), Some(1_773_946_830_000));
        assert_eq!(parse_utc("2026-13-01T00:00Z"), None);
        assert_eq!(parse_utc("2026-03-19 19:00"), None);
        assert_eq!(march_first(2026), parse_utc("2026-03-01T00:00Z").unwrap());
    }

    #[test]
    fn seasons() {
        let at = |s: &str| parse_utc(s).unwrap();
        assert_eq!(season_for(at("2026-12-19T12:00Z")), 2027);
        assert_eq!(season_for(at("2027-02-28T23:59Z")), 2027);
        assert_eq!(season_for(at("2027-03-20T12:00Z")), 2027);
        assert_eq!(season_for(at("2027-04-30T12:00Z")), 2027);
        assert_eq!(season_for(at("2027-05-01T00:00Z")), 2028);
    }
}
