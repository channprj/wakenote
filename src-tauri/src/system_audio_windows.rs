//! Windows system-audio capture using WASAPI loopback.
//!
//! Loopback records the mix that the default output device is playing, which
//! is how Meet, Zoom, and YouTube audio reach the pipeline. A process id can
//! be stored for source tracking; capture still uses the output mix because
//! that is the path every desktop app shares.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use chrono::Utc;
use windows::Win32::Media::Audio::{
    AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
    IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, WAVEFORMATEX,
    WAVEFORMATEXTENSIBLE, eConsole, eRender,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::System::ProcessStatus::K32GetModuleBaseNameW;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, TRUE};
use windows::core::BOOL;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
};
use windows::core::PWSTR;

use super::{
    SystemAudioTarget, downmix_interleaved_to_mono, frame_duration_ms, window_snapshot_from_metadata,
};
use crate::live_capture::{AudioFrame, AudioStreamHandle, LiveCaptureError};
use crate::source_watcher::WindowSnapshot;

const WAVE_FORMAT_PCM: u16 = 1;
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
const REFTIMES_PER_SEC: i64 = 10_000_000;

pub(super) fn start_system_audio(
    _target: Option<SystemAudioTarget>,
    sample_rate: u32,
    on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync>,
) -> Result<Box<dyn AudioStreamHandle>, LiveCaptureError> {
    let stop = Arc::new(AtomicBool::new(false));
    let error = Arc::new(Mutex::new(None));
    let thread_stop = Arc::clone(&stop);
    let thread_error = Arc::clone(&error);
    let handle = thread::Builder::new()
        .name("wakenote-wasapi-loopback".into())
        .spawn(move || {
            if let Err(message) = capture_loop(sample_rate, on_frame, thread_stop) {
                if let Ok(mut slot) = thread_error.lock() {
                    *slot = Some(message);
                }
            }
        })
        .map_err(|error| LiveCaptureError::Cpal(error.to_string()))?;

    Ok(Box::new(WasapiLoopbackHandle {
        stop,
        error,
        thread: Mutex::new(Some(handle)),
    }))
}

struct WasapiLoopbackHandle {
    stop: Arc<AtomicBool>,
    error: Arc<Mutex<Option<String>>>,
    thread: Mutex<Option<JoinHandle<()>>>,
}

impl AudioStreamHandle for WasapiLoopbackHandle {
    fn runtime_error(&self) -> Option<String> {
        self.error.lock().ok().and_then(|slot| slot.clone())
    }
}

impl Drop for WasapiLoopbackHandle {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Ok(mut thread) = self.thread.lock()
            && let Some(handle) = thread.take()
        {
            let _ = handle.join();
        }
    }
}

fn capture_loop(
    target_rate: u32,
    on_frame: Arc<dyn Fn(AudioFrame) + Send + Sync>,
    stop: Arc<AtomicBool>,
) -> Result<(), String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|error| format!("system audio device enumerator: {error}"))?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|error| format!("default output device: {error}"))?;
        let client: IAudioClient = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|error| format!("system audio client: {error}"))?;
        let format_ptr = client
            .GetMixFormat()
            .map_err(|error| format!("system audio mix format: {error}"))?;
        let format = MixFormat::from_ptr(format_ptr)?;
        client
            .Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK,
                REFTIMES_PER_SEC,
                0,
                format_ptr,
                None,
            )
            .map_err(|error| format!("system audio initialize: {error}"))?;
        let capture: IAudioCaptureClient = client
            .GetService()
            .map_err(|error| format!("system audio capture client: {error}"))?;
        client
            .Start()
            .map_err(|error| format!("system audio start: {error}"))?;

        let mut pending = Vec::new();
        while !stop.load(Ordering::SeqCst) {
            thread::sleep(Duration::from_millis(10));
            loop {
                let packet = capture
                    .GetNextPacketSize()
                    .map_err(|error| format!("system audio packet: {error}"))?;
                if packet == 0 {
                    break;
                }
                let mut data = std::ptr::null_mut();
                let mut frames = 0u32;
                let mut flags = 0u32;
                capture
                    .GetBuffer(&mut data, &mut frames, &mut flags, None, None)
                    .map_err(|error| format!("system audio buffer: {error}"))?;
                let silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0;
                let samples = if silent || data.is_null() || frames == 0 {
                    vec![0.0; frames as usize]
                } else {
                    format.decode(data, frames as usize)
                };
                capture
                    .ReleaseBuffer(frames)
                    .map_err(|error| format!("system audio release: {error}"))?;
                pending.extend(resample_mono(&samples, format.sample_rate, target_rate));
                let frame_samples = (target_rate as usize / 50).max(1);
                while pending.len() >= frame_samples {
                    let chunk: Vec<f32> = pending.drain(..frame_samples).collect();
                    on_frame(AudioFrame {
                        duration_ms: frame_duration_ms(chunk.len(), target_rate),
                        samples: chunk,
                        captured_at: Utc::now(),
                    });
                }
            }
        }
        let _ = client.Stop();
        CoTaskMemFree(Some(format_ptr as _));
        Ok(())
    }
}

struct MixFormat {
    sample_rate: u32,
    channels: usize,
    bits: u16,
    format_tag: u16,
}

impl MixFormat {
    unsafe fn from_ptr(ptr: *mut WAVEFORMATEX) -> Result<Self, String> {
        unsafe {
            if ptr.is_null() {
                return Err("system audio mix format is empty".into());
            }
            let format = &*ptr;
            let mut tag = format.wFormatTag;
            if tag == WAVE_FORMAT_EXTENSIBLE {
                let extensible = &*(ptr as *const WAVEFORMATEXTENSIBLE);
                tag = extensible.SubFormat.data1 as u16;
            }
            Ok(Self {
                sample_rate: format.nSamplesPerSec,
                channels: format.nChannels as usize,
                bits: format.wBitsPerSample,
                format_tag: tag,
            })
        }
    }

    unsafe fn decode(&self, data: *mut u8, frames: usize) -> Vec<f32> {
        unsafe {
            let count = frames.saturating_mul(self.channels);
            let interleaved = if self.format_tag == WAVE_FORMAT_IEEE_FLOAT && self.bits == 32 {
                std::slice::from_raw_parts(data as *const f32, count).to_vec()
            } else if self.format_tag == WAVE_FORMAT_PCM && self.bits == 16 {
                std::slice::from_raw_parts(data as *const i16, count)
                    .iter()
                    .map(|sample| f32::from(*sample) / 32768.0)
                    .collect()
            } else if self.bits == 32 {
                std::slice::from_raw_parts(data as *const i32, count)
                    .iter()
                    .map(|sample| *sample as f32 / 2147483648.0)
                    .collect()
            } else {
                vec![0.0; count]
            };
            downmix_interleaved_to_mono(&interleaved, self.channels.max(1))
        }
    }
}

fn resample_mono(samples: &[f32], from_rate: u32, to_rate: u32) -> Vec<f32> {
    if samples.is_empty() || from_rate == 0 || to_rate == 0 || from_rate == to_rate {
        return samples.to_vec();
    }
    let out_len = ((samples.len() as u64) * u64::from(to_rate) / u64::from(from_rate)) as usize;
    if out_len == 0 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(out_len);
    let ratio = from_rate as f64 / to_rate as f64;
    for index in 0..out_len {
        let source = index as f64 * ratio;
        let left = source.floor() as usize;
        let right = (left + 1).min(samples.len() - 1);
        let frac = (source - left as f64) as f32;
        out.push(samples[left] * (1.0 - frac) + samples[right] * frac);
    }
    out
}

pub(super) fn enumerate_windows() -> Result<Vec<WindowSnapshot>, String> {
    unsafe {
        let mut windows = Vec::new();
        let _ = EnumWindows(
            Some(enum_windows_proc),
            LPARAM(&mut windows as *mut Vec<WindowSnapshot> as isize),
        );
        Ok(windows)
    }
}

unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() {
            return TRUE;
        }
        let length = GetWindowTextLengthW(hwnd);
        if length <= 0 {
            return TRUE;
        }
        let mut buffer = vec![0u16; length as usize + 1];
        let written = GetWindowTextW(hwnd, &mut buffer);
        if written <= 0 {
            return TRUE;
        }
        let title = String::from_utf16_lossy(&buffer[..written as usize]);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let app_name = process_name(pid).unwrap_or_else(|| format!("pid-{pid}"));
        if let Some(snapshot) = window_snapshot_from_metadata(Some(&title), Some(&app_name), pid as i32)
        {
            let windows = &mut *(lparam.0 as *mut Vec<WindowSnapshot>);
            windows.push(snapshot);
        }
        TRUE
    }
}

fn process_name(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = [0u16; 260];
        let written = K32GetModuleBaseNameW(handle, None, &mut buffer);
        let _ = CloseHandle(handle);
        if written == 0 {
            return None;
        }
        let name = String::from_utf16_lossy(&buffer[..written as usize]);
        Some(
            name.trim_end_matches(".exe")
                .trim_end_matches(".EXE")
                .to_string(),
        )
    }
}

#[allow(dead_code)]
fn unused_pwstr(_: PWSTR) {}
