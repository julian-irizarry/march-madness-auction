use std::fmt;
use std::future::Future;
use std::path::PathBuf;
use std::time::Duration;

use crate::espn;
use crate::model::Match;

/// Somewhere a season's games come from.
pub trait Source {
    fn season(&self, year: i32) -> impl Future<Output = Result<Vec<Match>, SourceError>> + Send;
}

#[derive(Debug)]
pub enum SourceError {
    Http(reqwest::Error),
    Status(u16),
    Json(serde_json::Error),
    Io(std::io::Error),
}

impl fmt::Display for SourceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SourceError::Http(e) => write!(f, "request failed: {e}"),
            SourceError::Status(code) => write!(f, "source answered {code}"),
            SourceError::Json(e) => write!(f, "unreadable response: {e}"),
            SourceError::Io(e) => write!(f, "can't read the file: {e}"),
        }
    }
}

impl std::error::Error for SourceError {}

/// ESPN's public scoreboard.
pub struct Espn {
    client: reqwest::Client,
    base: String,
}

pub const ESPN_BASE: &str =
    "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard";

impl Espn {
    /// `base` is the scoreboard URL, so tests can point it at a local server.
    pub fn new(base: &str) -> Result<Self, SourceError> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .user_agent("march-madness-auction")
            .build()
            .map_err(SourceError::Http)?;
        Ok(Espn {
            client,
            base: base.to_string(),
        })
    }
}

impl Source for Espn {
    async fn season(&self, year: i32) -> Result<Vec<Match>, SourceError> {
        let response = self
            .client
            .get(&self.base)
            .query(&[
                ("dates", year.to_string().as_str()),
                ("seasontype", "3"),
                ("groups", "100"),
                ("limit", "200"),
            ])
            .send()
            .await
            .map_err(SourceError::Http)?;
        if !response.status().is_success() {
            return Err(SourceError::Status(response.status().as_u16()));
        }
        let body = response.text().await.map_err(SourceError::Http)?;
        espn::parse(&body).map_err(SourceError::Json)
    }
}

/// A JSON file of `Match`es: a fallback when ESPN is down, and a way to load a
/// bracket by hand.
pub struct File(pub PathBuf);

impl Source for File {
    async fn season(&self, _year: i32) -> Result<Vec<Match>, SourceError> {
        let body = std::fs::read_to_string(&self.0).map_err(SourceError::Io)?;
        serde_json::from_str(&body).map_err(SourceError::Json)
    }
}
