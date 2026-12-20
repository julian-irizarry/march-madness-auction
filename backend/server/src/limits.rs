//! Per-address rate limits and connection caps. IPv6 addresses count per /64.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv6Addr};
use std::sync::{Arc, Mutex};

use mma_core::Millis;

/// Token buckets keyed by client address.
pub struct RateLimit {
    capacity: f64,
    every: f64,
    buckets: Mutex<HashMap<IpAddr, Bucket>>,
}

const MAX_TRACKED: usize = 10_000;

impl RateLimit {
    /// Up to `capacity` at once, with one more allowed every `every` ms.
    pub fn new(capacity: u32, every: Millis) -> Self {
        RateLimit {
            capacity: f64::from(capacity),
            every: every as f64,
            buckets: Mutex::new(HashMap::new()),
        }
    }

    /// Ok, or how many ms until the address may try again.
    pub fn check(&self, ip: IpAddr, now: Millis) -> Result<(), Millis> {
        let mut buckets = self.buckets.lock().unwrap();
        if buckets.len() >= MAX_TRACKED {
            buckets.retain(|_, b| b.level(now, self.capacity, self.every) < self.capacity);
        }
        buckets
            .entry(key(ip))
            .or_insert(Bucket {
                tokens: self.capacity,
                at: now,
            })
            .take(now, self.capacity, self.every)
    }
}

/// One token bucket, as used by a single socket.
#[derive(Debug, Clone, Copy)]
pub struct Bucket {
    tokens: f64,
    at: Millis,
}

impl Bucket {
    pub fn full(capacity: u32, now: Millis) -> Self {
        Bucket {
            tokens: f64::from(capacity),
            at: now,
        }
    }

    fn level(&self, now: Millis, capacity: f64, every: f64) -> f64 {
        (self.tokens + (now - self.at).max(0) as f64 / every).min(capacity)
    }

    pub fn take(&mut self, now: Millis, capacity: f64, every: f64) -> Result<(), Millis> {
        self.tokens = self.level(now, capacity, every);
        self.at = now;
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            Ok(())
        } else {
            Err(((1.0 - self.tokens) * every).ceil() as Millis)
        }
    }
}

/// Open sockets, per address and in total.
pub struct Connections {
    per_address: usize,
    total: usize,
    open: Mutex<(usize, HashMap<IpAddr, usize>)>,
}

impl Connections {
    pub fn new(per_address: usize, total: usize) -> Self {
        Connections {
            per_address,
            total,
            open: Mutex::new((0, HashMap::new())),
        }
    }

    /// A slot for one socket, released when the guard drops; None when full.
    pub fn open(self: &Arc<Self>, ip: IpAddr) -> Option<ConnectionGuard> {
        let ip = key(ip);
        let mut open = self.open.lock().unwrap();
        let (total, by_ip) = &mut *open;
        let mine = by_ip.entry(ip).or_default();
        if *total >= self.total || *mine >= self.per_address {
            if *mine == 0 {
                by_ip.remove(&ip);
            }
            return None;
        }
        *mine += 1;
        *total += 1;
        Some(ConnectionGuard {
            connections: self.clone(),
            ip,
        })
    }
}

pub struct ConnectionGuard {
    connections: Arc<Connections>,
    ip: IpAddr,
}

impl Drop for ConnectionGuard {
    fn drop(&mut self) {
        let mut open = self.connections.open.lock().unwrap();
        let (total, by_ip) = &mut *open;
        *total -= 1;
        if let Some(n) = by_ip.get_mut(&self.ip) {
            *n -= 1;
            if *n == 0 {
                by_ip.remove(&self.ip);
            }
        }
    }
}

/// The address limits count against: IPv4 as is, IPv6 by its /64.
fn key(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => {
            let s = v6.segments();
            IpAddr::V6(Ipv6Addr::new(s[0], s[1], s[2], s[3], 0, 0, 0, 0))
        }
        v4 => v4,
    }
}

pub struct Limits {
    pub create: RateLimit,
    pub join: RateLimit,
    pub read: RateLimit,
    pub sockets: Arc<Connections>,
    /// Commands one socket may send: a burst, then one per `socket_every` ms.
    pub socket_burst: u32,
    pub socket_every: Millis,
    pub games: GameCaps,
}

/// How much the games may hold, so floods fill a cap instead of memory or disk.
#[derive(Debug, Clone, Copy)]
pub struct GameCaps {
    /// Games with a task running: lobbies and auctions.
    pub live: usize,
    /// Stored lobbies; past this, new games are refused.
    pub lobbies: u64,
    /// Events one game may hold; past this, only the clock adds more.
    pub events: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            create: RateLimit::new(5, 10 * 60_000),
            join: RateLimit::new(10, 6_000),
            read: RateLimit::new(60, 1_000),
            sockets: Arc::new(Connections::new(16, 4_096)),
            socket_burst: 20,
            socket_every: 100,
            games: GameCaps {
                live: 500,
                lobbies: 20_000,
                events: 50_000,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn buckets_refill_over_time() {
        let limit = RateLimit::new(2, 1_000);
        let ip: IpAddr = "203.0.113.7".parse().unwrap();
        assert_eq!(limit.check(ip, 0), Ok(()));
        assert_eq!(limit.check(ip, 0), Ok(()));
        assert_eq!(limit.check(ip, 0), Err(1_000));
        assert_eq!(limit.check(ip, 400), Err(600));
        assert_eq!(limit.check(ip, 1_000), Ok(()));
        assert_eq!(limit.check("203.0.113.8".parse().unwrap(), 1_000), Ok(()));
    }

    #[test]
    fn ipv6_counts_per_64() {
        let limit = RateLimit::new(1, 60_000);
        assert_eq!(limit.check("2001:db8::1".parse().unwrap(), 0), Ok(()));
        assert!(limit.check("2001:db8::ffff".parse().unwrap(), 0).is_err());
        assert_eq!(limit.check("2001:db8:0:1::1".parse().unwrap(), 0), Ok(()));
    }

    #[test]
    fn connection_slots_free_on_drop() {
        let conns = Arc::new(Connections::new(2, 3));
        let a: IpAddr = "198.51.100.1".parse().unwrap();
        let b: IpAddr = "198.51.100.2".parse().unwrap();
        let first = conns.open(a).unwrap();
        let _second = conns.open(a).unwrap();
        assert!(conns.open(a).is_none());
        let _third = conns.open(b).unwrap();
        assert!(conns.open(b).is_none(), "total cap");
        drop(first);
        assert!(conns.open(a).is_some());
    }
}
