//! Linux: logind's `PrepareForSleep` on the system bus. ICMM holds a delay
//! inhibitor while awake, so a sleep waits until the connection has said
//! it's being checked, then lets it go.

use std::time::Duration;

use futures_util::StreamExt;
use zbus::zvariant::OwnedFd;
use zbus::{Connection, Proxy};

use super::{Power, signal};

/// What `PrepareForSleep(start)` says.
pub fn prepare_for_sleep(start: bool) -> Power {
    match start {
        true => Power::Sleeping,
        false => Power::Woke,
    }
}

/// How long a sleep waits for the page to show the check: logind's own cap
/// is 5 s by default.
const HOLD: Duration = Duration::from_millis(500);

/// Listens on the system bus for the app's life.
pub fn start() {
    tauri::async_runtime::spawn(async {
        if let Err(e) = listen().await {
            tracing::warn!(
                "couldn't hear when this computer sleeps ({e}); the wall clock stands in"
            );
        }
    });
}

async fn listen() -> zbus::Result<()> {
    let bus = Connection::system().await?;
    let logind = Proxy::new(
        &bus,
        "org.freedesktop.login1",
        "/org/freedesktop/login1",
        "org.freedesktop.login1.Manager",
    )
    .await?;
    let mut signals = logind.receive_signal("PrepareForSleep").await?;
    let mut held = inhibit(&logind).await;
    while let Some(message) = signals.next().await {
        let Ok(start) = message.body().deserialize::<bool>() else {
            continue;
        };
        signal(prepare_for_sleep(start));
        if start {
            // The connection publishes at once; the page gets a moment to
            // paint it before the lid's frame is kept.
            tokio::time::sleep(HOLD).await;
            held = None;
        } else if held.is_none() {
            held = inhibit(&logind).await;
        }
    }
    drop(held);
    tracing::warn!("logind stopped sending sleep signals; the wall clock stands in");
    Ok(())
}

/// A delay inhibitor on sleep, while ICMM holds it; `None` where logind
/// won't give one, and then a sleep doesn't wait.
async fn inhibit(logind: &Proxy<'_>) -> Option<OwnedFd> {
    let why = "Shows ICMM's connection as being checked before this computer sleeps";
    let held = logind
        .call::<_, _, OwnedFd>("Inhibit", &("sleep", "ICMM", why, "delay"))
        .await;
    match held {
        Ok(fd) => Some(fd),
        Err(e) => {
            tracing::info!("no delay before sleep ({e})");
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepare_for_sleep_says_which_way() {
        assert_eq!(prepare_for_sleep(true), Power::Sleeping);
        assert_eq!(prepare_for_sleep(false), Power::Woke);
    }
}
