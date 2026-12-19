use std::env;

use axum::http::HeaderName;

/// Settings read from the environment. `Default` is what tests use.
#[derive(Debug, Clone)]
pub struct Config {
    /// Pin the tournament year instead of following the calendar (`MMA_SEASON`).
    pub season: Option<i32>,
    /// Let games start after tip-off, for trying things out on a past season
    /// (`MMA_IGNORE_CUTOFF=1`).
    pub ignore_cutoff: bool,
    /// Mark the session cookie `Secure`; off only for plain-HTTP testing
    /// (`MMA_INSECURE_COOKIE=1`).
    pub cookie_secure: bool,
    /// Header a trusted proxy puts the client's address in, such as `CF-Connecting-IP`
    /// (`MMA_CLIENT_IP_HEADER`). Without it, limits key on the peer address.
    pub client_ip_header: Option<HeaderName>,
    /// Origins allowed besides the request's own host (`MMA_ALLOWED_ORIGINS`, comma-separated).
    pub allowed_origins: Vec<String>,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            season: None,
            ignore_cutoff: false,
            cookie_secure: true,
            client_ip_header: None,
            allowed_origins: vec![],
        }
    }
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let flag = |name: &str| env::var(name).is_ok_and(|v| v == "1" || v == "true");
        let season = match env::var("MMA_SEASON") {
            Ok(v) => Some(
                v.parse()
                    .map_err(|_| format!("MMA_SEASON={v} isn't a year"))?,
            ),
            Err(_) => None,
        };
        let client_ip_header = match env::var("MMA_CLIENT_IP_HEADER") {
            Ok(v) => Some(
                HeaderName::try_from(v.as_str())
                    .map_err(|_| format!("MMA_CLIENT_IP_HEADER={v} isn't a header name"))?,
            ),
            Err(_) => None,
        };
        let allowed_origins = env::var("MMA_ALLOWED_ORIGINS")
            .map(|v| {
                v.split(',')
                    .map(|o| o.trim().to_string())
                    .filter(|o| !o.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        Ok(Config {
            season,
            ignore_cutoff: flag("MMA_IGNORE_CUTOFF"),
            cookie_secure: !flag("MMA_INSECURE_COOKIE"),
            client_ip_header,
            allowed_origins,
        })
    }
}
