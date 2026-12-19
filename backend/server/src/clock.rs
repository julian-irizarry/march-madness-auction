use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mma_core::Millis;
use tokio::sync::watch;

/// Where the server's time comes from: the system clock, or one that tests move by hand.
#[derive(Clone)]
pub enum Clock {
    System,
    Manual(Arc<watch::Sender<Millis>>),
}

impl Clock {
    pub fn manual(start: Millis) -> Self {
        Clock::Manual(Arc::new(watch::Sender::new(start)))
    }

    pub fn now(&self) -> Millis {
        match self {
            Clock::System => SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |d| d.as_millis() as Millis),
            Clock::Manual(time) => *time.borrow(),
        }
    }

    /// Moves a manual clock forward. The system clock ignores it.
    pub fn advance(&self, by: Millis) {
        if let Clock::Manual(time) = self {
            time.send_modify(|now| *now += by);
        }
    }

    pub async fn sleep_until(&self, at: Millis) {
        match self {
            Clock::System => {
                let wait = (at - self.now()).max(0) as u64;
                tokio::time::sleep(Duration::from_millis(wait)).await;
            }
            Clock::Manual(time) => {
                let _ = time.subscribe().wait_for(|now| *now >= at).await;
            }
        }
    }
}
