//! This computer's sleep and wake, as its operating system signals them
//! (#583; the signals, their timing and their limits are in
//! `docs/research/585-os-sleep-wake-signals.md` on `research/585-os-sleep-wake-signals`).
//!
//! One app-wide watcher hands each signal to every connection, which starts
//! its **Wake check** from it. The signal before sleep matters most: no
//! OS's wake signal reaches the app before the first frame after a wake,
//! which is whatever the window painted last, so only a state published
//! before sleep can make that frame honest.
//!
//! - **macOS:** `NSWorkspaceWillSleepNotification` and
//!   `NSWorkspaceDidWakeNotification` on the workspace's own notification
//!   center. A DarkWake sends neither.
//! - **Windows:** `PowerRegisterSuspendResumeNotification` with a callback:
//!   `PBT_APMSUSPEND` and `PBT_APMRESUMEAUTOMATIC`. Registering is also what
//!   opts ICMM into Modern Standby's messages.
//! - **Linux:** logind's `PrepareForSleep(true)` and `(false)` on the system
//!   bus, holding a delay inhibitor so the state is published before the
//!   computer sleeps.
//!
//! Each connection also keeps watching the wall clock (`connection`'s
//! `watch_the_wall_clock`): it catches a DarkWake, a process frozen or
//! suspended without a signal, a sleep not started through logind, and a
//! watcher that couldn't register.

use std::sync::LazyLock;

use tokio::sync::broadcast;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(windows)]
mod windows;

/// What a connection hears of this computer's sleep and wake.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Power {
    /// The OS: this computer is about to sleep.
    Sleeping,
    /// The OS: it woke.
    Woke,
    /// The wall clock: it slept between two looks, whether or not the OS
    /// said so, or has yet. On macOS that may be a DarkWake, with the lid
    /// still shut and the computer about to sleep again.
    Slept,
}

/// The OS's signals, to every connection that listens.
static SIGNALS: LazyLock<broadcast::Sender<Power>> = LazyLock::new(|| broadcast::channel(16).0);

/// The OS's signals from now on.
pub fn signals() -> broadcast::Receiver<Power> {
    SIGNALS.subscribe()
}

/// Hands an OS signal to every connection. Never blocks: the OS calls this
/// from its own thread, the main one on macOS.
pub fn signal(power: Power) {
    match power {
        Power::Sleeping => tracing::info!("this computer is going to sleep"),
        _ => tracing::info!("this computer woke from sleep (its own signal)"),
    }
    // With no connection listening there's no one to tell.
    let _ = SIGNALS.send(power);
}

/// Starts listening for the OS's signals, for the app's life. Where it
/// can't, it says so in the log, and the wall-clock watch stands in.
pub fn start() {
    #[cfg(target_os = "macos")]
    macos::start();
    #[cfg(windows)]
    windows::start();
    #[cfg(target_os = "linux")]
    linux::start();
}
