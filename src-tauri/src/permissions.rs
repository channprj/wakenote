use std::{
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
};

use serde::{Deserialize, Serialize};

pub const PERMISSION_GUIDANCE_EVENT: &str = "permission-guidance-required";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionGuidanceFeature {
    DictationRecording,
    DictationInsertion,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionGuidanceKind {
    Accessibility,
    Microphone,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PermissionGuidancePayload {
    pub feature: PermissionGuidanceFeature,
    pub permission: PermissionGuidanceKind,
}

impl PermissionGuidancePayload {
    pub const fn dictation_recording() -> Self {
        Self {
            feature: PermissionGuidanceFeature::DictationRecording,
            permission: PermissionGuidanceKind::Microphone,
        }
    }

    pub const fn dictation_insertion() -> Self {
        Self {
            feature: PermissionGuidanceFeature::DictationInsertion,
            permission: PermissionGuidanceKind::Accessibility,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionGrantStatus {
    Unknown,
    NotDetermined,
    Granted,
    Denied,
    Restricted,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PermissionState {
    pub status: PermissionGrantStatus,
    pub label: &'static str,
    pub detail: &'static str,
    pub can_request: bool,
    pub can_open_settings: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppPermissions {
    pub accessibility: PermissionState,
    pub microphone: PermissionState,
    pub screen_recording: PermissionState,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PermissionSettingsRequest {
    pub program: PathBuf,
    pub target: String,
}

pub fn permission_snapshot() -> AppPermissions {
    AppPermissions {
        accessibility: accessibility_permission_state_for_status(accessibility_permission_status()),
        microphone: microphone_permission_state_for_status(microphone_permission_status()),
        screen_recording: screen_recording_permission_state_for_status(
            screen_recording_permission_status(),
        ),
    }
}

pub fn request_microphone_permission() -> AppPermissions {
    AppPermissions {
        accessibility: accessibility_permission_state_for_status(accessibility_permission_status()),
        microphone: microphone_permission_state_for_status(request_microphone_access_if_needed()),
        screen_recording: screen_recording_permission_state_for_status(
            screen_recording_permission_status(),
        ),
    }
}

pub fn request_screen_recording_permission() -> AppPermissions {
    AppPermissions {
        accessibility: accessibility_permission_state_for_status(accessibility_permission_status()),
        microphone: microphone_permission_state_for_status(microphone_permission_status()),
        screen_recording: screen_recording_permission_state_for_status(
            request_screen_recording_access(),
        ),
    }
}

pub fn request_accessibility_permission() -> AppPermissions {
    AppPermissions {
        accessibility: accessibility_permission_state_for_status(
            request_accessibility_access_if_needed(),
        ),
        microphone: microphone_permission_state_for_status(microphone_permission_status()),
        screen_recording: screen_recording_permission_state_for_status(
            screen_recording_permission_status(),
        ),
    }
}

pub fn open_accessibility_permission_settings() -> Result<(), String> {
    let request = accessibility_permission_settings_request();
    Command::new(request.program)
        .arg(request.target)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub fn accessibility_permission_settings_request() -> PermissionSettingsRequest {
    #[cfg(windows)]
    {
        PermissionSettingsRequest {
            program: crate::host::file_manager_program(),
            target: "ms-settings:easeofaccess".to_string(),
        }
    }
    #[cfg(not(windows))]
    {
        PermissionSettingsRequest {
            program: PathBuf::from("/usr/bin/open"),
            target: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
                .to_string(),
        }
    }
}

pub fn accessibility_permission_state_for_status(status: PermissionGrantStatus) -> PermissionState {
    match status {
        PermissionGrantStatus::Granted => PermissionState {
            status,
            label: "Allowed",
            detail: "WakeNote can type Dictation results into the focused app.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::NotDetermined | PermissionGrantStatus::Denied => PermissionState {
            status,
            label: "Needs access",
            detail: "WakeNote needs Accessibility access to type Dictation results at the cursor.",
            can_request: true,
            can_open_settings: true,
        },
        PermissionGrantStatus::Restricted => PermissionState {
            status,
            label: "Restricted",
            detail: "Accessibility access is restricted by macOS policy.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::Unsupported => PermissionState {
            status,
            label: "Unsupported",
            detail: "This platform does not expose Accessibility permission status.",
            can_request: false,
            can_open_settings: false,
        },
        PermissionGrantStatus::Unknown => PermissionState {
            status,
            label: "Unknown",
            detail: "WakeNote could not determine Accessibility permission status.",
            can_request: true,
            can_open_settings: true,
        },
    }
}

#[cfg(target_os = "macos")]
fn accessibility_permission_status() -> PermissionGrantStatus {
    if accessibility_access_is_granted() {
        PermissionGrantStatus::Granted
    } else {
        PermissionGrantStatus::NotDetermined
    }
}

#[cfg(windows)]
fn accessibility_permission_status() -> PermissionGrantStatus {
    PermissionGrantStatus::Granted
}

#[cfg(not(any(target_os = "macos", windows)))]
fn accessibility_permission_status() -> PermissionGrantStatus {
    PermissionGrantStatus::Unsupported
}

#[cfg(target_os = "macos")]
fn request_accessibility_access_if_needed() -> PermissionGrantStatus {
    if request_accessibility_access() {
        PermissionGrantStatus::Granted
    } else {
        PermissionGrantStatus::Denied
    }
}

#[cfg(windows)]
fn request_accessibility_access_if_needed() -> PermissionGrantStatus {
    PermissionGrantStatus::Granted
}

#[cfg(not(any(target_os = "macos", windows)))]
fn request_accessibility_access_if_needed() -> PermissionGrantStatus {
    PermissionGrantStatus::Unsupported
}

#[cfg(target_os = "macos")]
use core_foundation::{
    base::TCFType,
    boolean::CFBoolean,
    dictionary::{CFDictionary, CFDictionaryRef},
    string::{CFString, CFStringRef},
};

#[cfg(target_os = "macos")]
#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> bool;

    #[link_name = "kAXTrustedCheckOptionPrompt"]
    static AX_TRUSTED_CHECK_OPTION_PROMPT: CFStringRef;
}

#[cfg(target_os = "macos")]
pub fn accessibility_access_is_granted() -> bool {
    accessibility_access_is_granted_with_prompt(false)
}

#[cfg(target_os = "macos")]
pub fn request_accessibility_access() -> bool {
    accessibility_access_is_granted_with_prompt(true)
}

#[cfg(target_os = "macos")]
fn accessibility_access_is_granted_with_prompt(open_prompt: bool) -> bool {
    // SAFETY: The key is a process-lifetime Core Foundation constant. The
    // get-rule wrapper balances its temporary retain when dropped.
    let prompt_key = unsafe { CFString::wrap_under_get_rule(AX_TRUSTED_CHECK_OPTION_PROMPT) };
    let prompt_value = if open_prompt {
        CFBoolean::true_value()
    } else {
        CFBoolean::false_value()
    };
    let options = CFDictionary::from_CFType_pairs(&[(prompt_key, prompt_value)]);

    // SAFETY: AXIsProcessTrustedWithOptions only reads this valid dictionary
    // during the call. This is also the permission gate used by Enigo, the
    // native input backend that emits Dictation's Command+V.
    unsafe { AXIsProcessTrustedWithOptions(options.as_concrete_TypeRef()) }
}

pub fn open_screen_recording_permission_settings() -> Result<(), String> {
    let request = screen_recording_permission_settings_request();
    Command::new(request.program)
        .arg(request.target)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub fn screen_recording_permission_settings_request() -> PermissionSettingsRequest {
    #[cfg(windows)]
    {
        PermissionSettingsRequest {
            program: crate::host::file_manager_program(),
            target: "ms-settings:privacy".to_string(),
        }
    }
    #[cfg(not(windows))]
    {
        PermissionSettingsRequest {
            program: PathBuf::from("/usr/bin/open"),
            target: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
                .to_string(),
        }
    }
}

pub fn screen_recording_permission_state_for_status(
    status: PermissionGrantStatus,
) -> PermissionState {
    match status {
        PermissionGrantStatus::Granted => PermissionState {
            status,
            label: "Allowed",
            detail: "WakeNote can capture system audio (Google Meet, YouTube).",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::NotDetermined => PermissionState {
            status,
            label: "Needs access",
            detail: "Needed to record calls and the sound of other apps, not your microphone. Turn on WakeNote in System Settings, then restart WakeNote if it was just reinstalled.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::Denied => PermissionState {
            status,
            label: "Denied",
            detail: "Enable Screen Recording for WakeNote in System Settings.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::Restricted => PermissionState {
            status,
            label: "Restricted",
            detail: "Screen Recording access is restricted by macOS policy.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::Unsupported => PermissionState {
            status,
            label: "Unsupported",
            detail: "This platform does not expose Screen Recording permission status.",
            can_request: false,
            can_open_settings: false,
        },
        PermissionGrantStatus::Unknown => PermissionState {
            status,
            label: "Unknown",
            detail: "WakeNote could not determine Screen Recording permission status.",
            can_request: false,
            can_open_settings: true,
        },
    }
}

/// Reading a microphone's properties before the person has decided makes macOS
/// ask on its own and blocks the reading thread until they answer. Callers skip
/// the reading instead, so the question comes with an explanation.
pub fn microphone_access_undecided() -> bool {
    static DECIDED: AtomicBool = AtomicBool::new(false);
    if DECIDED.load(Ordering::Relaxed) {
        return false;
    }
    let undecided = microphone_permission_status() == PermissionGrantStatus::NotDetermined;
    DECIDED.store(!undecided, Ordering::Relaxed);
    undecided
}

pub fn open_microphone_permission_settings() -> Result<(), String> {
    let request = microphone_permission_settings_request();
    Command::new(request.program)
        .arg(request.target)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub fn microphone_permission_settings_request() -> PermissionSettingsRequest {
    #[cfg(windows)]
    {
        PermissionSettingsRequest {
            program: crate::host::file_manager_program(),
            target: "ms-settings:privacy-microphone".to_string(),
        }
    }
    #[cfg(not(windows))]
    {
        PermissionSettingsRequest {
            program: PathBuf::from("/usr/bin/open"),
            target: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"
                .to_string(),
        }
    }
}

pub fn microphone_permission_state_for_status(status: PermissionGrantStatus) -> PermissionState {
    match status {
        PermissionGrantStatus::Granted => PermissionState {
            status,
            label: "Allowed",
            detail: "WakeNote can use the microphone.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::NotDetermined => PermissionState {
            status,
            label: "Not requested",
            detail: "WakeNote needs microphone access before recording can start.",
            can_request: true,
            can_open_settings: false,
        },
        PermissionGrantStatus::Denied => PermissionState {
            status,
            label: "Denied",
            detail: "Enable Microphone for WakeNote in System Settings.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::Restricted => PermissionState {
            status,
            label: "Restricted",
            detail: "Microphone access is restricted by macOS policy.",
            can_request: false,
            can_open_settings: true,
        },
        PermissionGrantStatus::Unsupported => PermissionState {
            status,
            label: "Unsupported",
            detail: "This platform does not expose microphone permission status.",
            can_request: false,
            can_open_settings: false,
        },
        PermissionGrantStatus::Unknown => PermissionState {
            status,
            label: "Unknown",
            detail: "WakeNote could not determine microphone permission status.",
            can_request: false,
            can_open_settings: true,
        },
    }
}

#[cfg(target_os = "macos")]
fn microphone_permission_status() -> PermissionGrantStatus {
    use objc2_av_foundation::{AVAuthorizationStatus, AVCaptureDevice, AVMediaTypeAudio};

    let Some(media_type) = (unsafe { AVMediaTypeAudio }) else {
        return PermissionGrantStatus::Unknown;
    };
    let status = unsafe { AVCaptureDevice::authorizationStatusForMediaType(media_type) };

    if status == AVAuthorizationStatus::Authorized {
        PermissionGrantStatus::Granted
    } else if status == AVAuthorizationStatus::Denied {
        PermissionGrantStatus::Denied
    } else if status == AVAuthorizationStatus::Restricted {
        PermissionGrantStatus::Restricted
    } else if status == AVAuthorizationStatus::NotDetermined {
        PermissionGrantStatus::NotDetermined
    } else {
        PermissionGrantStatus::Unknown
    }
}

#[cfg(windows)]
fn microphone_permission_status() -> PermissionGrantStatus {
    windows_microphone_consent()
}

#[cfg(not(any(target_os = "macos", windows)))]
fn microphone_permission_status() -> PermissionGrantStatus {
    PermissionGrantStatus::Unsupported
}

#[cfg(target_os = "macos")]
fn request_microphone_access_if_needed() -> PermissionGrantStatus {
    use std::{sync::mpsc, time::Duration};

    use block2::{DynBlock, RcBlock};
    use objc2::runtime::Bool;
    use objc2_av_foundation::{AVCaptureDevice, AVMediaTypeAudio};

    if microphone_permission_status() != PermissionGrantStatus::NotDetermined {
        return microphone_permission_status();
    }

    let Some(media_type) = (unsafe { AVMediaTypeAudio }) else {
        return PermissionGrantStatus::Unknown;
    };
    let (sender, receiver) = mpsc::channel();
    let block = RcBlock::new(move |granted: Bool| {
        let _ = sender.send(granted.as_bool());
    });
    let block: &DynBlock<dyn Fn(Bool)> = &block;

    unsafe {
        AVCaptureDevice::requestAccessForMediaType_completionHandler(media_type, block);
    }

    match receiver.recv_timeout(Duration::from_secs(120)) {
        Ok(_) => microphone_permission_status(),
        Err(_) => PermissionGrantStatus::Unknown,
    }
}

#[cfg(windows)]
fn request_microphone_access_if_needed() -> PermissionGrantStatus {
    let status = windows_microphone_consent();
    if matches!(
        status,
        PermissionGrantStatus::Denied | PermissionGrantStatus::Restricted
    ) {
        let _ = open_microphone_permission_settings();
    }
    windows_microphone_consent()
}

#[cfg(not(any(target_os = "macos", windows)))]
fn request_microphone_access_if_needed() -> PermissionGrantStatus {
    PermissionGrantStatus::Unsupported
}

#[cfg(target_os = "macos")]
fn screen_recording_permission_status() -> PermissionGrantStatus {
    use objc2_core_graphics::CGPreflightScreenCaptureAccess;

    // Preflight reports granted-or-not without prompting. It can't tell "denied"
    // apart from "never asked", so a non-grant maps to NotDetermined and the UI
    // offers a request (which is a no-op prompt if the user already decided).
    if CGPreflightScreenCaptureAccess() {
        PermissionGrantStatus::Granted
    } else {
        PermissionGrantStatus::NotDetermined
    }
}

#[cfg(windows)]
fn screen_recording_permission_status() -> PermissionGrantStatus {
    // WASAPI loopback records the output mix and does not use a separate
    // Screen Recording grant.
    PermissionGrantStatus::Granted
}

#[cfg(not(any(target_os = "macos", windows)))]
fn screen_recording_permission_status() -> PermissionGrantStatus {
    PermissionGrantStatus::Unsupported
}

#[cfg(target_os = "macos")]
fn request_screen_recording_access() -> PermissionGrantStatus {
    use objc2_core_graphics::CGRequestScreenCaptureAccess;

    // Prompts on first call and returns whether access is granted; later calls
    // return the current grant state without re-prompting.
    if CGRequestScreenCaptureAccess() {
        PermissionGrantStatus::Granted
    } else {
        PermissionGrantStatus::Denied
    }
}

#[cfg(windows)]
fn request_screen_recording_access() -> PermissionGrantStatus {
    PermissionGrantStatus::Granted
}

#[cfg(windows)]
fn windows_microphone_consent() -> PermissionGrantStatus {
    let hkcu = windows_registry_consent(
        "HKCU",
        r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone",
    );
    if hkcu != PermissionGrantStatus::Unknown {
        return hkcu;
    }
    PermissionGrantStatus::Granted
}

#[cfg(windows)]
fn windows_registry_consent(root: &str, path: &str) -> PermissionGrantStatus {
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, REG_SZ, RegCloseKey, RegOpenKeyExW,
        RegQueryValueExW,
    };
    use windows::core::PCWSTR;

    let hkey = if root == "HKLM" {
        HKEY_LOCAL_MACHINE
    } else {
        HKEY_CURRENT_USER
    };
    let mut wide: Vec<u16> = std::ffi::OsStr::new(path).encode_wide().collect();
    wide.push(0);
    unsafe {
        let mut key = HKEY::default();
        if RegOpenKeyExW(hkey, PCWSTR(wide.as_ptr()), Some(0), KEY_READ, &mut key) != ERROR_SUCCESS {
            return PermissionGrantStatus::Unknown;
        }
        let mut value_name: Vec<u16> = std::ffi::OsStr::new("Value").encode_wide().collect();
        value_name.push(0);
        let mut kind = REG_SZ;
        let mut buffer = [0u16; 64];
        let mut size = (buffer.len() * 2) as u32;
        let status = RegQueryValueExW(
            key,
            PCWSTR(value_name.as_ptr()),
            None,
            Some(&mut kind),
            Some(buffer.as_mut_ptr() as *mut u8),
            Some(&mut size),
        );
        let _ = RegCloseKey(key);
        if status != ERROR_SUCCESS {
            return PermissionGrantStatus::Unknown;
        }
        let len = (size as usize / 2).saturating_sub(1);
        let value = String::from_utf16_lossy(&buffer[..len.min(buffer.len())]);
        match value.trim() {
            "Allow" => PermissionGrantStatus::Granted,
            "Deny" => PermissionGrantStatus::Denied,
            _ => PermissionGrantStatus::Unknown,
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn request_screen_recording_access() -> PermissionGrantStatus {
    PermissionGrantStatus::Unsupported
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dictation_guidance_payloads_serialize_closed_identifiers() {
        assert_eq!(
            serde_json::to_value(PermissionGuidancePayload::dictation_recording()).unwrap(),
            serde_json::json!({
                "feature": "dictation_recording",
                "permission": "microphone",
            })
        );
        assert_eq!(
            serde_json::to_value(PermissionGuidancePayload::dictation_insertion()).unwrap(),
            serde_json::json!({
                "feature": "dictation_insertion",
                "permission": "accessibility",
            })
        );
    }

    #[test]
    fn screen_recording_states_never_request_natively_and_always_open_settings() {
        for status in [
            PermissionGrantStatus::Granted,
            PermissionGrantStatus::NotDetermined,
            PermissionGrantStatus::Denied,
        ] {
            let state = screen_recording_permission_state_for_status(status);
            assert_eq!(state.status, status);
            assert!(!state.can_request, "{status:?}");
            assert!(state.can_open_settings, "{status:?}");
            if status == PermissionGrantStatus::NotDetermined {
                assert_eq!(state.label, "Needs access");
                assert!(state.detail.contains("System Settings"));
            }
        }
    }

    #[test]
    fn settings_links_target_their_own_privacy_panes() {
        #[cfg(target_os = "macos")]
        for (request, pane) in [
            (
                screen_recording_permission_settings_request(),
                "Privacy_ScreenCapture",
            ),
            (
                accessibility_permission_settings_request(),
                "Privacy_Accessibility",
            ),
        ] {
            assert!(request.target.contains(pane), "{pane}");
        }
        #[cfg(windows)]
        {
            assert!(
                microphone_permission_settings_request()
                    .target
                    .contains("privacy-microphone")
            );
        }
    }

    #[test]
    fn accessibility_permission_explains_dictation_input() {
        let state = accessibility_permission_state_for_status(PermissionGrantStatus::NotDetermined);
        assert!(state.detail.contains("Dictation"));
        assert!(state.can_request);
        assert!(state.can_open_settings);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn accessibility_check_matches_native_text_input_permission() {
        let settings = enigo::Settings {
            open_prompt_to_get_permissions: false,
            ..Default::default()
        };

        assert_eq!(
            accessibility_access_is_granted(),
            enigo::Enigo::new(&settings).is_ok()
        );
    }
}
