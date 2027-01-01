#[cfg(any(target_os = "macos", windows))]
use std::sync::{Mutex, OnceLock};

#[cfg(any(target_os = "macos", windows))]
use enigo::{Enigo, Keyboard, Settings};
#[cfg(target_os = "macos")]
use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
#[cfg(target_os = "macos")]
use objc2_foundation::NSString;

pub fn should_type_transcript_text(text: &str) -> bool {
    !text.trim().is_empty()
}

pub fn auto_transcript_input_text(text: &str, trailing_space: bool) -> Option<String> {
    if !should_type_transcript_text(text) {
        return None;
    }

    let mut text = text.trim_end().to_string();
    if trailing_space {
        text.push(' ');
    }
    Some(text)
}

pub fn dictation_input_text(text: &str, remove_trailing_space: bool) -> Option<String> {
    if !should_type_transcript_text(text) {
        return None;
    }

    Some(if remove_trailing_space {
        text.trim_end().to_string()
    } else {
        text.to_string()
    })
}

pub fn auto_transcript_input_should_type(
    enabled: bool,
    live_chunk_id: Option<u64>,
    text: &str,
) -> bool {
    enabled && live_chunk_id.is_some() && should_type_transcript_text(text)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClipboardAfterInput {
    KeepInputText,
    PreservePrevious,
}

pub const fn dictation_clipboard_after_input(copy_to_clipboard: bool) -> ClipboardAfterInput {
    if copy_to_clipboard {
        ClipboardAfterInput::KeepInputText
    } else {
        ClipboardAfterInput::PreservePrevious
    }
}

pub fn type_text_into_focused_cursor(text: &str) -> Result<(), String> {
    type_text_into_focused_cursor_with_clipboard(text, ClipboardAfterInput::KeepInputText)
}

pub fn type_text_into_focused_cursor_with_clipboard(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    if !should_type_transcript_text(text) {
        return Ok(());
    }

    type_text_into_focused_cursor_platform(text, clipboard_after_input)
}

pub fn type_dictation_text_into_focused_cursor_with_clipboard(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    if !should_type_transcript_text(text) {
        return Ok(());
    }

    type_dictation_text_into_focused_cursor_platform(text, clipboard_after_input)
}

pub fn copy_dictation_text_to_clipboard(text: &str) -> Result<(), String> {
    if !should_type_transcript_text(text) {
        return Ok(());
    }

    copy_dictation_text_to_clipboard_platform(text)
}

trait TextInputBackend {
    fn copy_to_clipboard(&mut self, text: &str) -> Result<(), String>;
    fn can_type(&self) -> bool;
    fn request_type_access(&mut self);
    fn type_text(&mut self, text: &str) -> Result<(), String>;
}

fn input_text_with_backend(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
    backend: &mut impl TextInputBackend,
) -> Result<(), String> {
    match clipboard_after_input {
        ClipboardAfterInput::KeepInputText => {
            backend.copy_to_clipboard(text)?;
            if !backend.can_type() {
                backend.request_type_access();
                if !backend.can_type() {
                    return Err(accessibility_permission_error().to_string());
                }
            }
            backend.type_text(text)
        }
        ClipboardAfterInput::PreservePrevious => {
            if !backend.can_type() {
                backend.request_type_access();
                if !backend.can_type() {
                    return Err(accessibility_permission_preserving_clipboard_error().to_string());
                }
            }

            backend.type_text(text)
        }
    }
}

fn input_text_without_access_request_with_backend(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
    backend: &mut impl TextInputBackend,
) -> Result<(), String> {
    match clipboard_after_input {
        ClipboardAfterInput::KeepInputText => {
            backend.copy_to_clipboard(text)?;
            if !backend.can_type() {
                return Err(accessibility_permission_error().to_string());
            }
        }
        ClipboardAfterInput::PreservePrevious => {
            if !backend.can_type() {
                backend.copy_to_clipboard(text)?;
                return Err(accessibility_permission_error().to_string());
            }
        }
    }
    backend.type_text(text)
}

fn copy_dictation_text_with_backend(
    text: &str,
    backend: &mut impl TextInputBackend,
) -> Result<(), String> {
    if !should_type_transcript_text(text) {
        return Ok(());
    }
    backend.copy_to_clipboard(text)
}

#[cfg(target_os = "macos")]
struct MacTextInputBackend;

#[cfg(target_os = "macos")]
impl TextInputBackend for MacTextInputBackend {
    fn copy_to_clipboard(&mut self, text: &str) -> Result<(), String> {
        let pasteboard = NSPasteboard::generalPasteboard();
        let text = NSString::from_str(text);
        pasteboard.clearContents();
        if !pasteboard.setString_forType(&text, unsafe { NSPasteboardTypeString }) {
            return Err("Could not copy Dictation text to the macOS pasteboard".to_string());
        }
        Ok(())
    }

    fn can_type(&self) -> bool {
        crate::permissions::accessibility_access_is_granted()
    }

    fn request_type_access(&mut self) {
        let _ = crate::permissions::request_accessibility_access();
    }

    fn type_text(&mut self, text: &str) -> Result<(), String> {
        static INPUT: OnceLock<Mutex<Option<Enigo>>> = OnceLock::new();
        let mut input = INPUT
            .get_or_init(|| Mutex::new(None))
            .lock()
            .map_err(|error| format!("Could not lock the native text input: {error}"))?;
        if input.is_none() {
            *input = Some(
                Enigo::new(&Settings::default())
                    .map_err(|error| format!("Could not initialize native text input: {error}"))?,
            );
        }
        input
            .as_mut()
            .expect("native text input initialized")
            .text(text)
            .map_err(|error| format!("Could not type Dictation text: {error}"))
    }
}

#[cfg(target_os = "macos")]
fn type_text_into_focused_cursor_platform(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    with_mac_text_input(|backend| input_text_with_backend(text, clipboard_after_input, backend))
}

#[cfg(target_os = "macos")]
fn type_dictation_text_into_focused_cursor_platform(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    with_mac_text_input(|backend| {
        input_text_without_access_request_with_backend(text, clipboard_after_input, backend)
    })
}

#[cfg(target_os = "macos")]
fn with_mac_text_input<T>(
    operation: impl FnOnce(&mut MacTextInputBackend) -> Result<T, String>,
) -> Result<T, String> {
    static TEXT_INPUT: OnceLock<Mutex<()>> = OnceLock::new();
    let _operation = TEXT_INPUT
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|error| format!("Could not lock the native text input: {error}"))?;
    operation(&mut MacTextInputBackend)
}

#[cfg(target_os = "macos")]
fn copy_dictation_text_to_clipboard_platform(text: &str) -> Result<(), String> {
    with_mac_text_input(|backend| copy_dictation_text_with_backend(text, backend))
}

#[cfg(windows)]
struct WindowsTextInputBackend;

#[cfg(windows)]
impl TextInputBackend for WindowsTextInputBackend {
    fn copy_to_clipboard(&mut self, text: &str) -> Result<(), String> {
        windows_set_clipboard_text(text)
    }

    fn can_type(&self) -> bool {
        true
    }

    fn request_type_access(&mut self) {}

    fn type_text(&mut self, text: &str) -> Result<(), String> {
        static INPUT: OnceLock<Mutex<Option<Enigo>>> = OnceLock::new();
        let mut input = INPUT
            .get_or_init(|| Mutex::new(None))
            .lock()
            .map_err(|error| format!("Could not lock the native text input: {error}"))?;
        if input.is_none() {
            *input = Some(
                Enigo::new(&Settings::default())
                    .map_err(|error| format!("Could not initialize native text input: {error}"))?,
            );
        }
        input
            .as_mut()
            .expect("native text input initialized")
            .text(text)
            .map_err(|error| format!("Could not type Dictation text: {error}"))
    }
}

#[cfg(windows)]
fn type_text_into_focused_cursor_platform(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    with_windows_text_input(|backend| input_text_with_backend(text, clipboard_after_input, backend))
}

#[cfg(windows)]
fn type_dictation_text_into_focused_cursor_platform(
    text: &str,
    clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    with_windows_text_input(|backend| {
        input_text_without_access_request_with_backend(text, clipboard_after_input, backend)
    })
}

#[cfg(windows)]
fn with_windows_text_input<T>(
    operation: impl FnOnce(&mut WindowsTextInputBackend) -> Result<T, String>,
) -> Result<T, String> {
    static TEXT_INPUT: OnceLock<Mutex<()>> = OnceLock::new();
    let _operation = TEXT_INPUT
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|error| format!("Could not lock the native text input: {error}"))?;
    operation(&mut WindowsTextInputBackend)
}

#[cfg(windows)]
fn copy_dictation_text_to_clipboard_platform(text: &str) -> Result<(), String> {
    with_windows_text_input(|backend| copy_dictation_text_with_backend(text, backend))
}

#[cfg(windows)]
fn windows_set_clipboard_text(text: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::Foundation::{HANDLE, HWND};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
    use windows::Win32::System::Ole::CF_UNICODETEXT;

    let mut wide: Vec<u16> = std::ffi::OsStr::new(text).encode_wide().collect();
    wide.push(0);
    unsafe {
        OpenClipboard(Some(HWND::default())).map_err(|error| {
            format!("Could not open the Windows clipboard: {error}")
        })?;
        let result = (|| {
            EmptyClipboard().map_err(|error| {
                format!("Could not clear the Windows clipboard: {error}")
            })?;
            let bytes = wide.len() * 2;
            let handle = GlobalAlloc(GMEM_MOVEABLE, bytes).map_err(|error| {
                format!("Could not allocate clipboard memory: {error}")
            })?;
            let locked = GlobalLock(handle);
            if locked.is_null() {
                return Err("Could not lock clipboard memory".to_string());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), locked as *mut u16, wide.len());
            let _ = GlobalUnlock(handle);
            SetClipboardData(CF_UNICODETEXT.0 as u32, Some(HANDLE(handle.0)))
                .map_err(|error| format!("Could not copy Dictation text to the clipboard: {error}"))?;
            Ok(())
        })();
        let _ = CloseClipboard();
        result
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn type_text_into_focused_cursor_platform(
    _text: &str,
    _clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    Err("automatic transcript input is only supported on macOS".to_string())
}

#[cfg(not(any(target_os = "macos", windows)))]
fn type_dictation_text_into_focused_cursor_platform(
    _text: &str,
    _clipboard_after_input: ClipboardAfterInput,
) -> Result<(), String> {
    Err("automatic transcript input is only supported on macOS".to_string())
}

#[cfg(not(any(target_os = "macos", windows)))]
fn copy_dictation_text_to_clipboard_platform(_text: &str) -> Result<(), String> {
    Err("copying Dictation text is only supported on macOS".to_string())
}

pub fn accessibility_permission_error() -> &'static str {
    "The Dictation result was copied to the clipboard. WakeNote needs Accessibility permission to type it. Open System Settings → Privacy & Security → Accessibility and enable WakeNote."
}

pub fn accessibility_permission_preserving_clipboard_error() -> &'static str {
    "WakeNote needs Accessibility permission to type the Dictation result while preserving the clipboard. Open System Settings → Privacy & Security → Accessibility and enable WakeNote."
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct RecordingTextInputBackend {
        can_type: bool,
        grant_after_request: bool,
        copy_error: Option<String>,
        type_error: Option<String>,
        clipboard: String,
        focused_text: String,
        events: Vec<String>,
    }

    impl TextInputBackend for RecordingTextInputBackend {
        fn copy_to_clipboard(&mut self, text: &str) -> Result<(), String> {
            self.events.push(format!("copy:{text}"));
            if let Some(error) = self.copy_error.clone() {
                return Err(error);
            }
            self.clipboard = text.to_string();
            Ok(())
        }

        fn can_type(&self) -> bool {
            self.can_type
        }

        fn request_type_access(&mut self) {
            self.events.push("request-access".to_string());
            self.can_type = self.grant_after_request;
        }

        fn type_text(&mut self, text: &str) -> Result<(), String> {
            self.events.push(format!("type:{text}"));
            if let Some(error) = self.type_error.clone() {
                return Err(error);
            }
            self.focused_text.push_str(text);
            Ok(())
        }
    }

    #[test]
    fn dictation_copies_transcript_before_typing() {
        let mut backend = RecordingTextInputBackend {
            can_type: true,
            ..Default::default()
        };

        input_text_with_backend(
            "마이크 테스트",
            ClipboardAfterInput::KeepInputText,
            &mut backend,
        )
        .expect("dictation input");

        assert_eq!(backend.events, ["copy:마이크 테스트", "type:마이크 테스트"]);
        assert_eq!(backend.clipboard, "마이크 테스트");
        assert_eq!(backend.focused_text, "마이크 테스트");
    }

    #[test]
    fn input_failures_keep_mode_specific_clipboard_state() {
        for (label, text, mode, mut backend, events, clipboard, expected_error) in [
            (
                "denied copy mode still leaves the transcript on the clipboard",
                "clipboard fallback",
                ClipboardAfterInput::KeepInputText,
                RecordingTextInputBackend::default(),
                vec!["copy:clipboard fallback", "request-access"],
                "clipboard fallback",
                accessibility_permission_error(),
            ),
            (
                "denied preserve mode does not touch the clipboard",
                "temporary text",
                ClipboardAfterInput::PreservePrevious,
                RecordingTextInputBackend {
                    clipboard: "previous clipboard".to_string(),
                    ..Default::default()
                },
                vec!["request-access"],
                "previous clipboard",
                accessibility_permission_preserving_clipboard_error(),
            ),
            (
                "copy mode stops before typing when the clipboard write fails",
                "temporary text",
                ClipboardAfterInput::KeepInputText,
                RecordingTextInputBackend {
                    can_type: true,
                    copy_error: Some("copy failed".to_string()),
                    ..Default::default()
                },
                vec!["copy:temporary text"],
                "",
                "copy failed",
            ),
            (
                "copy mode keeps the transcript on the clipboard when direct input fails",
                "temporary text",
                ClipboardAfterInput::KeepInputText,
                RecordingTextInputBackend {
                    can_type: true,
                    type_error: Some("input failed".to_string()),
                    ..Default::default()
                },
                vec!["copy:temporary text", "type:temporary text"],
                "temporary text",
                "input failed",
            ),
            (
                "preserve mode keeps the existing clipboard when direct input fails",
                "temporary text",
                ClipboardAfterInput::PreservePrevious,
                RecordingTextInputBackend {
                    can_type: true,
                    type_error: Some("input failed".to_string()),
                    clipboard: "previous clipboard".to_string(),
                    ..Default::default()
                },
                vec!["type:temporary text"],
                "previous clipboard",
                "input failed",
            ),
        ] {
            let error = input_text_with_backend(text, mode, &mut backend).expect_err(label);

            assert_eq!(backend.events, events, "{label}");
            assert_eq!(backend.clipboard, clipboard, "{label}");
            assert!(backend.focused_text.is_empty(), "{label}");
            assert_eq!(error, expected_error, "{label}");
            if expected_error == accessibility_permission_error() {
                assert!(error.contains("copied"), "{label}");
                assert!(error.contains("clipboard"), "{label}");
            }
        }
    }

    #[test]
    fn clipboard_only_fallback_never_requests_type_access() {
        let mut backend = RecordingTextInputBackend::default();

        copy_dictation_text_with_backend("clipboard fallback", &mut backend)
            .expect("clipboard fallback");

        assert_eq!(backend.events, ["copy:clipboard fallback"]);
        assert_eq!(backend.clipboard, "clipboard fallback");
        assert!(!backend.can_type);
    }

    #[test]
    fn dictation_input_never_requests_access_when_the_preflight_changes() {
        for mode in [
            ClipboardAfterInput::KeepInputText,
            // Preserve mode still falls back to the clipboard without requesting access.
            ClipboardAfterInput::PreservePrevious,
        ] {
            let mut backend = RecordingTextInputBackend {
                clipboard: "previous clipboard".to_string(),
                grant_after_request: true,
                ..Default::default()
            };

            let error = input_text_without_access_request_with_backend(
                "clipboard fallback",
                mode,
                &mut backend,
            )
            .expect_err("access changed after preflight");

            assert_eq!(backend.events, ["copy:clipboard fallback"], "{mode:?}");
            assert_eq!(backend.clipboard, "clipboard fallback", "{mode:?}");
            assert_eq!(error, accessibility_permission_error(), "{mode:?}");
        }
    }

    #[test]
    fn preserve_mode_types_without_touching_the_clipboard() {
        let mut backend = RecordingTextInputBackend {
            can_type: true,
            clipboard: "previous clipboard".to_string(),
            ..Default::default()
        };

        input_text_with_backend(
            "temporary text",
            ClipboardAfterInput::PreservePrevious,
            &mut backend,
        )
        .expect("dictation input");

        assert_eq!(backend.events, ["type:temporary text"]);
        assert_eq!(backend.clipboard, "previous clipboard");
        assert_eq!(backend.focused_text, "temporary text");
    }

    #[test]
    fn dictation_input_can_remove_only_trailing_whitespace() {
        assert_eq!(
            dictation_input_text("  hello \n\t", true),
            Some("  hello".to_string())
        );
        assert_eq!(
            dictation_input_text("  hello \n\t", false),
            Some("  hello \n\t".to_string())
        );
        assert_eq!(dictation_input_text(" \n\t", true), None);
    }

    #[test]
    fn dictation_clipboard_setting_maps_to_the_requested_final_state() {
        assert_eq!(
            dictation_clipboard_after_input(true),
            ClipboardAfterInput::KeepInputText
        );
        assert_eq!(
            dictation_clipboard_after_input(false),
            ClipboardAfterInput::PreservePrevious
        );
    }

    #[test]
    fn accessibility_error_names_wakenote_and_the_required_permission() {
        let error = accessibility_permission_error();
        assert!(error.contains("WakeNote"));
        assert!(error.contains("Accessibility"));
        assert!(error.contains("Dictation"));
        assert!(error.contains("System Settings"));
    }
}
