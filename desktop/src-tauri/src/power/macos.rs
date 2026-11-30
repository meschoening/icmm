//! macOS: the workspace's will-sleep and did-wake notifications. They're
//! posted on the main thread, so the observer only hands each on.

use std::ptr::NonNull;

use block2::RcBlock;
use objc2_app_kit::{
    NSWorkspace, NSWorkspaceDidWakeNotification, NSWorkspaceWillSleepNotification,
};
use objc2_foundation::{NSNotification, NSNotificationName};

use super::{Power, signal};

/// Observes both notifications for the app's life.
pub fn start() {
    // SAFETY: AppKit's own statics, set before any code of ours runs.
    let (sleeping, woke) = unsafe {
        (
            NSWorkspaceWillSleepNotification,
            NSWorkspaceDidWakeNotification,
        )
    };
    observe(sleeping, Power::Sleeping);
    observe(woke, Power::Woke);
}

/// Hands `power` on each time the workspace posts `name`.
fn observe(name: &NSNotificationName, power: Power) {
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    let block = RcBlock::new(move |_: NonNull<NSNotification>| signal(power));
    // SAFETY: no object to match, and no queue, so the block runs on the
    // thread that posts, where it only sends on a channel.
    let observer = unsafe {
        center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &block)
    };
    // Observed for the app's life: the center holds the block until the
    // observer is removed, which is never.
    std::mem::forget(observer);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A notification posted on the workspace's center reaches the connections.
    #[test]
    fn the_workspaces_notifications_are_handed_on() {
        let mut heard = crate::power::signals();
        start();
        let center = NSWorkspace::sharedWorkspace().notificationCenter();
        // SAFETY: as AppKit posts them, with no object.
        unsafe {
            center.postNotificationName_object(NSWorkspaceWillSleepNotification, None);
            center.postNotificationName_object(NSWorkspaceDidWakeNotification, None);
        }
        assert_eq!(heard.try_recv().unwrap(), Power::Sleeping);
        assert_eq!(heard.try_recv().unwrap(), Power::Woke);
    }
}
