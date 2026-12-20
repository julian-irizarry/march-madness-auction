//! REST routes, the origin check, cookies and error responses.

use std::convert::Infallible;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use axum::extract::{ConnectInfo, FromRequestParts, Path, Request, State};
use axum::http::header::{CACHE_CONTROL, COOKIE, HOST, ORIGIN, RETRY_AFTER, SET_COOKIE, UPGRADE};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{AppendHeaders, IntoResponse, Response};
use axum::{Json, Router};
use mma_core::{Game, Millis, PlayerId, Reject, standings};
use mma_tournament::Match;

use crate::App;
use crate::code::{GameCode, hash_token, looks_like_token};
use crate::config::Config;
use crate::games::Failure;
use crate::protocol::{
    ApiErrorKind, CreateBody, ErrorBody, JoinBody, SeasonInfo, SeasonMatches, Seat, ServerMessage,
    View,
};
use crate::seasons::YEARS;

const COOKIE_NAME: &str = "mma";
// Long enough for a season, from the draft to the title game, without a visit; each visit renews it.
const COOKIE_DAYS: u32 = 60;
const MAX_BODY: usize = 8 * 1024;

/// A seat this request's cookie proves, and the cookie's token to renew it with.
pub(crate) struct Session {
    pub player: PlayerId,
    token: String,
}

pub fn api(app: App) -> Router {
    use axum::extract::DefaultBodyLimit;
    use axum::middleware::from_fn_with_state;
    use axum::routing::{get, post};
    use tower_http::set_header::SetResponseHeaderLayer;

    Router::new()
        .route("/health", get(health))
        .route("/season", get(season))
        .route("/seasons/{year}", get(season_matches))
        .route("/games", post(create))
        .route("/games/{code}", get(game))
        .route("/games/{code}/join", post(join))
        .route("/games/{code}/ws", get(crate::ws::upgrade))
        .fallback(|| async { ApiError::NotFound })
        .layer(from_fn_with_state(app.clone(), same_origin))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .layer(SetResponseHeaderLayer::overriding(
            CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ))
        .with_state(app)
}

#[derive(Debug)]
pub enum ApiError {
    NotFound,
    Forbidden,
    RateLimited(Millis),
    Rejected(Reject),
    Unavailable,
    Busy,
}

impl From<Failure> for ApiError {
    fn from(f: Failure) -> Self {
        match f {
            Failure::Rejected(r) => ApiError::Rejected(r),
            Failure::NotFound => ApiError::NotFound,
            Failure::Busy | Failure::Gone => ApiError::Busy,
            Failure::Storage => ApiError::Unavailable,
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, error) = match &self {
            ApiError::NotFound => (StatusCode::NOT_FOUND, ApiErrorKind::NotFound),
            ApiError::Forbidden => (StatusCode::FORBIDDEN, ApiErrorKind::ForbiddenOrigin),
            ApiError::RateLimited(_) => (StatusCode::TOO_MANY_REQUESTS, ApiErrorKind::RateLimited),
            ApiError::Rejected(_) => (StatusCode::CONFLICT, ApiErrorKind::Rejected),
            ApiError::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, ApiErrorKind::Unavailable),
            ApiError::Busy => (StatusCode::SERVICE_UNAVAILABLE, ApiErrorKind::Busy),
        };
        let retry = match &self {
            ApiError::RateLimited(ms) => Some(((ms + 999) / 1000).max(1)),
            _ => None,
        };
        let reject = match self {
            ApiError::Rejected(reject) => Some(reject),
            _ => None,
        };
        let mut response = (status, Json(ErrorBody { error, reject })).into_response();
        if let Some(secs) = retry {
            response
                .headers_mut()
                .insert(RETRY_AFTER, HeaderValue::from(secs));
        }
        response
    }
}

/// The address limits count against: from the trusted proxy's header if configured,
/// else the peer.
pub struct ClientIp(pub IpAddr);

impl FromRequestParts<App> for ClientIp {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self, Infallible> {
        let forwarded = app
            .config
            .client_ip_header
            .as_ref()
            .and_then(|h| parts.headers.get(h))
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .and_then(|v| v.trim().parse().ok());
        let peer = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|c| c.0.ip());
        Ok(ClientIp(
            forwarded.or(peer).unwrap_or(Ipv4Addr::UNSPECIFIED.into()),
        ))
    }
}

/// Refuses anything that changes state, and every socket, from another site's page.
/// Requests without an Origin come from outside a browser and carry no one's cookie.
async fn same_origin(State(app): State<App>, req: Request, next: Next) -> Response {
    let changes = !matches!(*req.method(), Method::GET | Method::HEAD);
    let upgrade = req.headers().contains_key(UPGRADE);
    if (changes || upgrade) && !origin_allowed(&app.config, &req) {
        return ApiError::Forbidden.into_response();
    }
    next.run(req).await
}

fn origin_allowed(config: &Config, req: &Request) -> bool {
    let Some(origin) = req.headers().get(ORIGIN) else {
        return true;
    };
    let Ok(origin) = origin.to_str() else {
        return false;
    };
    if config.allowed_origins.iter().any(|o| o == origin) {
        return true;
    }
    let host = req
        .headers()
        .get(HOST)
        .and_then(|h| h.to_str().ok())
        .or_else(|| req.uri().authority().map(|a| a.as_str()));
    match (origin.split_once("://"), host) {
        (Some((_, authority)), Some(host)) => authority.eq_ignore_ascii_case(host),
        _ => false,
    }
}

impl App {
    fn limit(&self, limit: &crate::limits::RateLimit, ip: IpAddr) -> Result<(), ApiError> {
        limit
            .check(ip, self.clock.now())
            .map_err(ApiError::RateLimited)
    }

    /// The player this request's cookie belongs to in `code`, if any.
    pub(crate) async fn session(&self, code: &GameCode, headers: &HeaderMap) -> Option<Session> {
        let token = headers
            .get_all(COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(';'))
            .filter_map(|c| c.trim().split_once('='))
            .find(|(name, value)| *name == COOKIE_NAME && looks_like_token(value))?
            .1;
        let player = self
            .store
            .session(code, &hash_token(token))
            .await
            .ok()
            .flatten()?;
        Some(Session {
            player,
            token: token.to_string(),
        })
    }

    fn cookie(&self, code: &GameCode, token: &str) -> String {
        let secure = if self.config.cookie_secure {
            "; Secure"
        } else {
            ""
        };
        format!(
            "{COOKIE_NAME}={token}; Path=/api/games/{code}; Max-Age={}; HttpOnly; SameSite=Strict{secure}",
            COOKIE_DAYS * 24 * 60 * 60,
        )
    }

    /// The session's own cookie again with a fresh lifetime, so a seat lasts while it's visited.
    pub(crate) fn renew(&self, code: &GameCode, session: Option<&Session>) -> Option<HeaderValue> {
        session.and_then(|s| HeaderValue::from_str(&self.cookie(code, &s.token)).ok())
    }

    /// A game as clients see it, with standings from the latest results.
    pub(crate) async fn snapshot(&self, view: &View, you: Option<PlayerId>) -> String {
        let standings = match self.seasons.get(view.year).await {
            Ok(t) => standings(&view.game, &view.field, &t.results()),
            Err(_) => standings(&view.game, &view.field, &[]),
        };
        ServerMessage::Snapshot {
            now: self.clock.now(),
            you,
            view,
            standings,
        }
        .to_json()
    }
}

async fn health() -> &'static str {
    "ok"
}

async fn season(
    State(app): State<App>,
    ClientIp(ip): ClientIp,
) -> Result<Json<SeasonInfo>, ApiError> {
    app.limit(&app.limits.read, ip)?;
    let t = app
        .seasons
        .current()
        .await
        .map_err(|_| ApiError::Unavailable)?;
    let practice = app
        .seasons
        .get(app.seasons.practice_year())
        .await
        .map_err(|_| ApiError::Unavailable)?;
    let now = app.clock.now();
    let field = t.field().is_some();
    let cutoff = t.cutoff();
    Ok(Json(SeasonInfo {
        year: t.year,
        now,
        field,
        cutoff,
        open: field && (app.config.ignore_cutoff || cutoff.is_some_and(|c| now < c)),
        over: t.is_over(),
        practice: practice.field().is_some().then_some(practice.year),
    }))
}

async fn season_matches(
    State(app): State<App>,
    ClientIp(ip): ClientIp,
    Path(year): Path<i32>,
) -> Result<Json<SeasonMatches>, ApiError> {
    app.limit(&app.limits.read, ip)?;
    if !YEARS.contains(&year) {
        return Err(ApiError::NotFound);
    }
    let t = app
        .seasons
        .get(year)
        .await
        .map_err(|_| ApiError::Unavailable)?;
    let mut matches: Vec<Match> = t.matches.values().cloned().collect();
    matches.sort_by_key(|m| (m.starts_at, m.round));
    Ok(Json(SeasonMatches { year, matches }))
}

async fn create(
    State(app): State<App>,
    ClientIp(ip): ClientIp,
    Json(body): Json<CreateBody>,
) -> Result<Response, ApiError> {
    app.limit(&app.limits.create, ip)?;
    let practice = body.practice.unwrap_or(false);
    let year = if practice {
        app.seasons.practice_year()
    } else {
        app.seasons.current_year()
    };
    let t = app
        .seasons
        .get(year)
        .await
        .map_err(|_| ApiError::Unavailable)?;
    let field = t.field().ok_or(ApiError::Rejected(Reject::NoField))?;
    let cutoff = if practice || app.config.ignore_cutoff {
        Millis::MAX
    } else {
        t.cutoff().ok_or(ApiError::Rejected(Reject::NoField))?
    };
    if app.clock.now() >= cutoff {
        return Err(ApiError::Rejected(Reject::TournamentStarted));
    }
    let created = Game::create(
        body.settings.unwrap_or_default(),
        &body.name,
        &field,
        cutoff,
        practice,
    )
    .map_err(ApiError::Rejected)?;
    let (code, token) = app.games.create(t.year, field, created).await?;
    let cookie = app.cookie(&code, token.as_str());
    Ok((
        StatusCode::CREATED,
        AppendHeaders([(SET_COOKIE, cookie)]),
        Json(Seat {
            code,
            player: PlayerId(0),
        }),
    )
        .into_response())
}

async fn join(
    State(app): State<App>,
    ClientIp(ip): ClientIp,
    Path(code): Path<String>,
    headers: HeaderMap,
    Json(body): Json<JoinBody>,
) -> Result<Response, ApiError> {
    let code = GameCode::parse(&code).ok_or(ApiError::NotFound)?;
    if let Some(session) = app.session(&code, &headers).await {
        let renewed = app.renew(&code, Some(&session));
        let mut res = Json(Seat {
            code,
            player: session.player,
        })
        .into_response();
        res.headers_mut().extend(renewed.map(|c| (SET_COOKIE, c)));
        return Ok(res);
    }
    app.limit(&app.limits.join, ip)?;
    let joined = app.games.join(&code, &body.name).await?;
    let cookie = app.cookie(&code, joined.token.as_str());
    Ok((
        StatusCode::CREATED,
        AppendHeaders([(SET_COOKIE, cookie)]),
        Json(Seat {
            code,
            player: joined.player,
        }),
    )
        .into_response())
}

/// The same snapshot a socket gets first, for pages that don't need live updates.
async fn game(
    State(app): State<App>,
    ClientIp(ip): ClientIp,
    Path(code): Path<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    app.limit(&app.limits.read, ip)?;
    let code = GameCode::parse(&code).ok_or(ApiError::NotFound)?;
    let view = app.games.view(&code).await?;
    let session = app.session(&code, &headers).await;
    let body = app
        .snapshot(&view, session.as_ref().map(|s| s.player))
        .await;
    let mut res = (
        [(
            axum::http::header::CONTENT_TYPE,
            HeaderValue::from_static("application/json"),
        )],
        body,
    )
        .into_response();
    res.headers_mut()
        .extend(app.renew(&code, session.as_ref()).map(|c| (SET_COOKIE, c)));
    Ok(res)
}
