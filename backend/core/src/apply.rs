//! How each event changes a game. `frontend/src/game/apply.ts` mirrors this.

use crate::event::Event;
use crate::game::{Auction, Bid, Game, LotState, Phase, Player, Purchase};

impl Game {
    /// Applies an event that `decide` produced. Never fails: events are facts.
    pub fn apply(&mut self, event: &Event) {
        match event {
            Event::Created { .. } => {}
            Event::PlayerJoined { player, name } => {
                let budget = self.settings.budget;
                self.players.insert(
                    *player,
                    Player {
                        name: name.clone(),
                        balance: budget,
                        won: vec![],
                    },
                );
                self.next_player = self.next_player.max(player.0 + 1);
            }
            Event::PlayerLeft { player } | Event::PlayerKicked { player } => {
                self.players.remove(player);
            }
            Event::Configured { settings } => {
                for p in self.players.values_mut() {
                    p.balance = settings.budget;
                }
                self.settings = settings.clone();
            }
            Event::AuctionStarted { order, opens } => {
                self.phase = Phase::Auction(Auction {
                    order: order.clone(),
                    index: 0,
                    lot: match opens {
                        Some(deadline) => LotState::Starting {
                            deadline: *deadline,
                        },
                        None => LotState::Between { deadline: 0 },
                    },
                    paused: None,
                });
            }
            Event::LotOpened { lot, deadline } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.index = a.order.iter().position(|l| l == lot).unwrap_or(a.index);
                    a.lot = LotState::Open {
                        deadline: *deadline,
                    };
                }
            }
            Event::BidPlaced {
                player,
                amount,
                deadline,
                ..
            } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.lot = LotState::Bidding {
                        high: Bid {
                            player: *player,
                            amount: *amount,
                        },
                        deadline: *deadline,
                    };
                }
            }
            Event::LotSold {
                lot,
                player,
                price,
                at,
                next,
            } => {
                if let Some(p) = self.players.get_mut(player) {
                    p.balance -= price;
                    p.won.push(Purchase {
                        lot: *lot,
                        price: *price,
                        at: *at,
                    });
                }
                if let Phase::Auction(a) = &mut self.phase {
                    a.lot = LotState::Between { deadline: *next };
                }
            }
            Event::LotUnsold { next, .. } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.lot = LotState::Between { deadline: *next };
                }
            }
            Event::Paused { remaining } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.paused = Some(*remaining);
                }
            }
            Event::Resumed { deadline } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.paused = None;
                    a.lot.set_deadline(*deadline);
                }
            }
            Event::AuctionEnded { at } => self.phase = Phase::Drafted { at: *at },
        }
    }
}
