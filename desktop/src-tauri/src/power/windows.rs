//! Windows: a suspend-and-resume callback, with no window. Without it,
//! Modern Standby's Desktop Activity Moderator tells ICMM nothing.

use std::ffi::c_void;

use windows_sys::Win32::System::Power::{
    DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS, PowerRegisterSuspendResumeNotification,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    DEVICE_NOTIFY_CALLBACK, PBT_APMRESUMEAUTOMATIC, PBT_APMSUSPEND,
};

use super::{Power, signal};

/// What a power broadcast says, if it's one ICMM hears. `PBT_APMRESUMESUSPEND`
/// always follows `PBT_APMRESUMEAUTOMATIC`, so only that one counts.
fn suspend_resume(event: u32) -> Option<Power> {
    match event {
        PBT_APMSUSPEND => Some(Power::Sleeping),
        PBT_APMRESUMEAUTOMATIC => Some(Power::Woke),
        _ => None,
    }
}

/// The callback Windows calls, on a thread of its own: it only hands the
/// event on, since every process opted in shares about 2 s before suspend.
unsafe extern "system" fn on_power(_: *const c_void, event: u32, _: *const c_void) -> u32 {
    if let Some(power) = suspend_resume(event) {
        signal(power);
    }
    0
}

/// Registers the callback for the app's life.
pub fn start() {
    // Windows reads it for as long as the registration lasts: the app's life.
    let params = Box::leak(Box::new(DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS {
        Callback: Some(on_power),
        Context: std::ptr::null_mut(),
    }));
    let mut registration = std::ptr::null_mut();
    // SAFETY: a callback registration, whose recipient is the parameters.
    let error = unsafe {
        PowerRegisterSuspendResumeNotification(
            DEVICE_NOTIFY_CALLBACK,
            (params as *mut DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS).cast(),
            &mut registration,
        )
    };
    if error != 0 {
        tracing::warn!(
            "couldn't hear when this computer sleeps (error {error}); the wall clock stands in"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::PBT_APMRESUMESUSPEND;

    #[test]
    fn suspend_and_resume_are_handed_on_and_nothing_else() {
        let mut heard = crate::power::signals();
        for event in [PBT_APMSUSPEND, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND] {
            // SAFETY: as Windows calls it, with no context or setting.
            unsafe { on_power(std::ptr::null(), event, std::ptr::null()) };
        }
        assert_eq!(heard.try_recv().unwrap(), Power::Sleeping);
        assert_eq!(heard.try_recv().unwrap(), Power::Woke);
        assert!(heard.try_recv().is_err());
    }
}
