//! Host paths and shell commands that differ between macOS and Windows.
//!
//! Callers keep using the same helpers; each platform supplies its own home
//! directory, file manager, and archive tool.

use std::path::{Path, PathBuf};
use std::process::Command;

/// Home directory used to expand `~` paths.
///
/// macOS sets `HOME`. Windows normally sets `USERPROFILE`; `HOME` is used when
/// a Unix-like shell exported it.
pub fn user_home_dir() -> Option<PathBuf> {
    env_path("HOME").or_else(|| {
        #[cfg(windows)]
        {
            env_path("USERPROFILE")
        }
        #[cfg(not(windows))]
        {
            None
        }
    })
}

fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// Opens a file or folder with the desktop's default handler.
pub fn open_path_command(path: impl AsRef<Path>) -> Command {
    #[cfg(target_os = "macos")]
    {
        let mut command = Command::new("/usr/bin/open");
        command.arg(path.as_ref());
        command
    }
    #[cfg(windows)]
    {
        let mut command = Command::new("explorer");
        command.arg(path.as_ref());
        command
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let mut command = Command::new("xdg-open");
        command.arg(path.as_ref());
        command
    }
}

/// Opens a URL in the default browser.
pub fn open_url_command(url: &str) -> Command {
    #[cfg(target_os = "macos")]
    {
        let mut command = Command::new("/usr/bin/open");
        command.arg(url);
        command
    }
    #[cfg(windows)]
    {
        let mut command = Command::new("explorer");
        command.arg(url);
        command
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let mut command = Command::new("xdg-open");
        command.arg(url);
        command
    }
}

/// Reveals a file in the file manager, or opens a folder.
pub fn reveal_path_command(path: impl AsRef<Path>, reveal: bool) -> Command {
    #[cfg(target_os = "macos")]
    {
        let mut command = Command::new("/usr/bin/open");
        if reveal {
            command.arg("-R");
        }
        command.arg(path.as_ref());
        command
    }
    #[cfg(windows)]
    {
        let mut command = Command::new("explorer");
        if reveal {
            command.arg(format!("/select,{}", path.as_ref().display()));
        } else {
            command.arg(path.as_ref());
        }
        command
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = reveal;
        open_path_command(path)
    }
}

pub fn file_manager_program() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        PathBuf::from("/usr/bin/open")
    }
    #[cfg(windows)]
    {
        PathBuf::from("explorer")
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        PathBuf::from("xdg-open")
    }
}

/// `tar` used to unpack downloaded model archives.
pub fn tar_command() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        PathBuf::from("/usr/bin/tar")
    }
    #[cfg(not(target_os = "macos"))]
    {
        PathBuf::from("tar")
    }
}

/// Extra `tar` flags that keep archive members from writing outside the
/// destination. macOS and GNU tar accept these; Windows ships bsdtar, which
/// ignores unknown long options on some builds, so they stay macOS-only.
pub fn tar_extract_safety_args() -> &'static [&'static str] {
    #[cfg(target_os = "macos")]
    {
        &["--no-recursion", "--no-same-owner", "--no-same-permissions"]
    }
    #[cfg(not(target_os = "macos"))]
    {
        &[]
    }
}

pub fn open_settings_uri(uri: &str) -> Result<(), String> {
    open_url_command(uri)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// Plays a short cue file and waits until it finishes.
///
/// macOS uses `afplay`. Windows uses the Media Control Interface, which can
/// play both WAV and MP3. MCI volume tops out at 1.0, so a louder cue plays
/// at full volume.
pub fn play_audio_file(path: &Path, volume: f32) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("/usr/bin/afplay")
            .args(["-v", &format!("{volume}")])
            .arg(path)
            .status()
            .map_err(|error| error.to_string())?;
        status
            .success()
            .then_some(())
            .ok_or_else(|| format!("afplay exited with {status}"))
    }
    #[cfg(windows)]
    {
        windows_play_audio_file(path, volume)
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (path, volume);
        Err("audio cue playback is not supported on this platform".to_string())
    }
}

#[cfg(windows)]
fn windows_play_audio_file(path: &Path, volume: f32) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use std::sync::atomic::{AtomicU64, Ordering};

    use windows::Win32::Media::Multimedia::mciSendStringW;
    use windows::core::PCWSTR;

    static SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn wide(text: &str) -> Vec<u16> {
        std::ffi::OsStr::new(text)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn mci(command: &str) -> Result<(), String> {
        let wide = wide(command);
        let status = unsafe { mciSendStringW(PCWSTR(wide.as_ptr()), None, None) };
        if status == 0 {
            Ok(())
        } else {
            Err(format!("Windows could not play the cue ({status})"))
        }
    }

    let alias = format!("wakenote_cue_{}", SEQUENCE.fetch_add(1, Ordering::Relaxed));
    let path_text = path.display().to_string().replace('"', "");
    mci(&format!("open \"{path_text}\" alias {alias}"))?;
    let close = || {
        let _ = mci(&format!("close {alias}"));
    };
    let mci_volume = (volume.clamp(0.0, 1.0) * 1000.0).round() as u32;
    if let Err(error) = mci(&format!("setaudio {alias} volume to {mci_volume}")) {
        close();
        return Err(error);
    }
    let played = mci(&format!("play {alias} wait"));
    close();
    played
}
