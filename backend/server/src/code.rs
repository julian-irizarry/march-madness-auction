use std::fmt;

use serde::Serialize;
use sha2::{Digest, Sha256};

/// 32 letters and digits, without 0, O, 1 or I, so a code read out on a call is unambiguous.
const ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LEN: usize = 6;

/// A game's public name, shared on the call: six characters, about a billion possibilities.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct GameCode(String);

impl GameCode {
    pub fn random() -> Self {
        let mut bytes = [0u8; CODE_LEN];
        getrandom::fill(&mut bytes).expect("the OS random source works");
        GameCode(
            bytes
                .iter()
                .map(|b| ALPHABET[usize::from(b & 31)] as char)
                .collect(),
        )
    }

    /// Only the exact form `random` makes; anything else is not a game.
    pub fn parse(s: &str) -> Option<Self> {
        (s.len() == CODE_LEN && s.bytes().all(|b| ALPHABET.contains(&b)))
            .then(|| GameCode(s.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for GameCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// A player's secret for one game, kept in a cookie. Only its hash is stored.
pub struct Token(String);

const TOKEN_BYTES: usize = 32;

impl Token {
    pub fn new() -> Self {
        let mut bytes = [0u8; TOKEN_BYTES];
        getrandom::fill(&mut bytes).expect("the OS random source works");
        Token(bytes.iter().map(|b| format!("{b:02x}")).collect())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn hash(&self) -> [u8; 32] {
        hash_token(&self.0)
    }
}

impl Default for Token {
    fn default() -> Self {
        Self::new()
    }
}

pub fn hash_token(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes()).into()
}

/// A cookie value that could be a token: 64 lowercase hex digits.
pub fn looks_like_token(s: &str) -> bool {
    s.len() == TOKEN_BYTES * 2 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_round_trip_and_reject_lookalikes() {
        let code = GameCode::random();
        assert_eq!(GameCode::parse(code.as_str()), Some(code));
        assert_eq!(GameCode::parse("K7P2QX").unwrap().as_str(), "K7P2QX");
        for bad in [
            "k7p2qx", "K7P2Q", "K7P2QXX", "K7P2Q0", "OOOOOO", "../../", "",
        ] {
            assert_eq!(GameCode::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn tokens_are_unique_and_hash_stably() {
        let (a, b) = (Token::new(), Token::new());
        assert_ne!(a.as_str(), b.as_str());
        assert!(looks_like_token(a.as_str()));
        assert_eq!(a.hash(), hash_token(a.as_str()));
        assert!(!looks_like_token("not-a-token"));
    }
}
