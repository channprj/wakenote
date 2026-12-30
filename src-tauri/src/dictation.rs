use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use serde::Serialize;
use tauri_plugin_global_shortcut::Shortcut;

use crate::audio::{MIC_NONZERO_DBFS, dbfs_from_samples};
use crate::dictionary::DictionaryContext;
use crate::live_capture::{AudioFrame, AudioInputBackend, AudioInputConfig};
use crate::multi_capture::{MicrophoneMixMode, MicrophoneMixer, MultiCaptureRuntime};
use crate::queue::{QueueIssueCode, QueueJobIssue};
use crate::recorder::{ChunkSource, RecordedChunk, Recorder, RecordingRequest};
use crate::settings::{
    AppSettings, CaptureMicrophoneEntry, MicrophoneSlot, SettingsPatch, TranscriptionLanguage,
    expand_user_path,
};
use crate::text_transform::dictation_step_message;
use crate::transcription::{
    Transcriber, TranscriptionError, TranscriptionExecution, TranscriptionRequest, resample_linear,
    should_skip_low_signal_audio, should_suppress_transcript_artifact,
};
use crate::voice_leveling::AudioFrameProcessor;

pub const DICTATION_PRESS_DEBOUNCE: Duration = Duration::from_millis(300);
pub const DICTATION_MAX_RECORDING_DURATION: Duration = Duration::from_secs(10 * 60);
/// The length from which a canceled recording is more than a false start.
const DICTATION_KEPT_WHEN_CANCELED: Duration = Duration::from_secs(30);
/// Samples without any sound after which the bubble names the microphone.
const DICTATION_SILENT_SAMPLES: usize = 3 * 16_000;
/// How long after a recording that ended by itself the press that was meant to
/// end it can still come.
const DICTATION_LATE_PRESS: Duration = Duration::from_secs(5);
/// How long the cancel key stays registered after a press when nothing reports
/// that it was let go.
const DICTATION_CANCEL_KEY_HOLD: Duration = Duration::from_secs(2);
pub const DICTATION_STATE_EVENT: &str = "dictation-state";
static NEXT_TEMP_WAV_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DictationStage {
    Idle,
    Recording,
    Transcribing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DictationStatePayload {
    pub state: DictationStage,
    /// Why the dictation before this state failed, for the app window.
    pub error: Option<String>,
}

/// Why a dictation typed nothing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DictationFailure {
    /// The cause in the bubble, which has room for two short lines. Never the
    /// words of a provider.
    pub bubble: String,
    pub error: String,
    /// What the app window says before and after the error, if anything.
    notice: Option<(&'static str, &'static str)>,
    /// The failed job that Activity lists, where the recording can be retried.
    issue: Option<QueueJobIssue>,
}

impl DictationFailure {
    fn new(bubble: &str, error: String, before: &'static str, after: &'static str) -> Self {
        Self {
            bubble: bubble.into(),
            error,
            notice: Some((before, after)),
            issue: None,
        }
    }

    fn retryable(mut self, issue: QueueJobIssue) -> Self {
        if let Some((_, after)) = &mut self.notice {
            *after = " Retry it in Activity.";
        }
        self.issue = Some(issue);
        self
    }

    pub fn no_speech() -> Self {
        Self {
            bubble: "No speech detected".into(),
            error: "No speech detected".into(),
            notice: None,
            issue: None,
        }
    }

    fn no_sound(microphone: &str) -> Self {
        let error = format!("No sound from {microphone}");
        Self::new(
            &error.clone(),
            error,
            "",
            " Check that it is not muted, or choose another microphone in Settings › Audio.",
        )
    }

    pub fn microphone(error: String) -> Self {
        Self::new(
            if ["not connected", "no input device", "no longer available"]
                .iter()
                .any(|gone| error.contains(gone))
            {
                "Microphone not connected"
            } else {
                "Microphone did not start"
            },
            error,
            "Nothing was recorded. ",
            " Check the microphone in Settings › Audio.",
        )
    }

    pub fn saving(error: String) -> Self {
        Self::new(
            "Could not save the recording",
            error,
            "The dictation could not be saved, so nothing was typed. ",
            " Check the save folder and the free disk space.",
        )
    }

    pub fn transcription(error: String) -> Self {
        let issue = QueueJobIssue::error(QueueIssueCode::Unknown, error.clone());
        Self::not_transcribed(error).retryable(issue)
    }

    fn not_transcribed(error: String) -> Self {
        Self::new(
            "Transcription failed",
            error,
            "The dictation was not transcribed. ",
            " The recording is kept in your save folder.",
        )
    }

    /// The recording is saved, its text is not.
    pub fn saving_text(error: String) -> Self {
        let issue = QueueJobIssue::error(QueueIssueCode::LocalIo, error.clone());
        Self::new(
            "Could not save the text",
            error,
            "The text could not be saved, so nothing was typed. ",
            "",
        )
        .retryable(issue)
    }

    pub fn typing(error: String) -> Self {
        Self::new(
            "Could not type · saved in Transcripts",
            error,
            "",
            " You can copy the text from Settings › Dictation › Recent dictations.",
        )
    }

    pub fn accessibility(error: String) -> Self {
        Self::new("Text copied · Accessibility access is off", error, "", "")
    }

    /// What Activity says about a dictation that was canceled.
    pub fn canceled() -> QueueJobIssue {
        QueueJobIssue::warning(QueueIssueCode::Cancelled, "cancelled by user")
    }

    pub fn activity_issue(&self) -> Option<QueueJobIssue> {
        self.issue.clone()
    }

    /// `None` when the bubble says enough.
    pub fn window_notice(&self) -> Option<String> {
        self.notice.map(|(before, after)| {
            let error = self.error.trim().trim_end_matches('.');
            format!("{before}{error}.{after}")
        })
    }
}

impl From<String> for DictationFailure {
    fn from(error: String) -> Self {
        Self::new("Dictation failed", error, "Dictation failed. ", "")
    }
}

impl From<&TranscriptionError> for DictationFailure {
    fn from(error: &TranscriptionError) -> Self {
        let mut failure = Self::not_transcribed(error.to_string());
        let issue = error.queue_issue();
        let code = issue.code;
        if !issue.is_discardable_activity_outcome() {
            failure = failure.retryable(issue);
        }
        let bubble = match code {
            QueueIssueCode::Authentication => "API key missing or rejected",
            QueueIssueCode::BillingLimit => "Provider spending limit reached",
            QueueIssueCode::RateLimit => "The provider is busy · try again",
            QueueIssueCode::Provider | QueueIssueCode::InvalidResponse => {
                "The provider reported an error"
            }
            QueueIssueCode::Transport => "No connection to the provider",
            QueueIssueCode::EmptyTranscript => "The model returned no text",
            QueueIssueCode::Model => {
                // The error names a path that nobody can use.
                failure.error = "The model is not downloaded".into();
                "Model not downloaded"
            }
            _ => return failure,
        };
        failure.bubble = bubble.into();
        failure
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DictationAction {
    StartRecording,
    EnhanceRecording,
    StopAndTranscribe,
    PlayStopCue,
    Ignore,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DictationShortcutEvent {
    Pressed,
    Released,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DictationHotkeyMode {
    Hold,
    Toggle,
    Enhanced,
}

impl DictationHotkeyMode {
    fn index(self) -> usize {
        match self {
            Self::Hold => 0,
            Self::Toggle => 1,
            Self::Enhanced => 2,
        }
    }
}

/// What a global shortcut does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShortcutAction {
    Dictate(DictationHotkeyMode),
    NextMode,
    /// Holds the id of an output mode.
    SelectMode(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShortcutRegistrationChange {
    Unchanged,
    Register(String),
    Unregister(String),
    Replace { previous: String, next: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhysicalModifierKey {
    LeftControl,
    RightControl,
    LeftAlt,
    RightAlt,
    LeftShift,
    RightShift,
    LeftCommand,
    RightCommand,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModifierShortcut {
    Chord(u8),
    Physical(PhysicalModifierKey),
}

impl ModifierShortcut {
    const CONTROL: u8 = 1 << 0;
    const ALT: u8 = 1 << 1;
    const SHIFT: u8 = 1 << 2;
    const COMMAND: u8 = 1 << 3;

    pub const fn new(control: bool, alt: bool, shift: bool, command: bool) -> Self {
        Self::Chord(
            (if control { Self::CONTROL } else { 0 })
                | (if alt { Self::ALT } else { 0 })
                | (if shift { Self::SHIFT } else { 0 })
                | (if command { Self::COMMAND } else { 0 }),
        )
    }

    fn contains(self, required: Self) -> bool {
        match (self, required) {
            (Self::Chord(pressed), Self::Chord(required)) => pressed & required == required,
            (Self::Physical(pressed), Self::Physical(required)) => pressed == required,
            _ => false,
        }
    }

    pub fn canonical_string(self) -> Option<String> {
        if let Self::Physical(key) = self {
            return Some(key.canonical_name().to_string());
        }
        let Self::Chord(bits) = self else {
            unreachable!()
        };
        let mut parts = Vec::new();
        for (mask, name) in [
            (Self::CONTROL, "ctrl"),
            (Self::ALT, "alt"),
            (Self::SHIFT, "shift"),
            (Self::COMMAND, "cmd"),
        ] {
            if bits & mask != 0 {
                parts.push(name);
            }
        }
        (parts.len() >= 2).then(|| parts.join("+"))
    }
}

impl PhysicalModifierKey {
    fn from_canonical_name(raw: &str) -> Option<Self> {
        match raw {
            "leftctrl" => Some(Self::LeftControl),
            "rightctrl" => Some(Self::RightControl),
            "leftalt" => Some(Self::LeftAlt),
            "rightalt" => Some(Self::RightAlt),
            "leftshift" => Some(Self::LeftShift),
            "rightshift" => Some(Self::RightShift),
            "leftcmd" => Some(Self::LeftCommand),
            "rightcmd" => Some(Self::RightCommand),
            _ => None,
        }
    }

    fn canonical_name(self) -> &'static str {
        match self {
            Self::LeftControl => "leftctrl",
            Self::RightControl => "rightctrl",
            Self::LeftAlt => "leftalt",
            Self::RightAlt => "rightalt",
            Self::LeftShift => "leftshift",
            Self::RightShift => "rightshift",
            Self::LeftCommand => "leftcmd",
            Self::RightCommand => "rightcmd",
        }
    }
}

#[derive(Debug, Default)]
pub struct ModifierShortcutRuntime {
    shortcut: Option<ModifierShortcut>,
    latched: bool,
    active: bool,
}

impl ModifierShortcutRuntime {
    pub fn register(&mut self, shortcut: ModifierShortcut) -> Result<(), String> {
        if self.shortcut.is_some() {
            return Err("a modifier-only dictation shortcut is already registered".to_string());
        }
        self.shortcut = Some(shortcut);
        self.latched = true;
        self.active = false;
        Ok(())
    }

    pub fn unregister(&mut self, shortcut: ModifierShortcut) {
        if self.shortcut == Some(shortcut) {
            self.shortcut = None;
            self.latched = false;
            self.active = false;
        }
    }

    pub fn is_registered(&self, shortcut: ModifierShortcut) -> bool {
        self.shortcut == Some(shortcut)
    }

    pub fn handle_modifiers(
        &mut self,
        pressed: ModifierShortcut,
    ) -> Option<DictationShortcutEvent> {
        let shortcut = self.shortcut?;
        if self.active {
            if pressed == shortcut {
                return None;
            }
            self.active = false;
            self.latched = true;
            return Some(DictationShortcutEvent::Released);
        };
        if !pressed.contains(shortcut) {
            self.latched = false;
            return None;
        }
        if self.latched {
            return None;
        }
        self.latched = true;
        if pressed != shortcut {
            return None;
        }
        self.active = true;
        Some(DictationShortcutEvent::Pressed)
    }
}

/// Each modifier hotkey keeps its own latch so hold and toggle can coexist.
#[derive(Debug, Default)]
pub struct DictationModifierShortcuts {
    shortcuts: Vec<(DictationHotkeyMode, ModifierShortcutRuntime)>,
}

impl DictationModifierShortcuts {
    pub fn register(
        &mut self,
        shortcut: ModifierShortcut,
        mode: DictationHotkeyMode,
    ) -> Result<(), String> {
        if self.is_registered(shortcut) {
            return Err("this modifier hotkey is already registered".into());
        }
        let mut runtime = ModifierShortcutRuntime::default();
        runtime.register(shortcut)?;
        self.shortcuts.push((mode, runtime));
        Ok(())
    }

    pub fn unregister(&mut self, shortcut: ModifierShortcut) {
        self.shortcuts
            .retain(|(_, runtime)| !runtime.is_registered(shortcut));
    }

    pub fn is_registered(&self, shortcut: ModifierShortcut) -> bool {
        self.shortcuts
            .iter()
            .any(|(_, runtime)| runtime.is_registered(shortcut))
    }

    pub fn handle_modifiers(
        &mut self,
        pressed: ModifierShortcut,
    ) -> Vec<(DictationShortcutEvent, DictationHotkeyMode)> {
        self.shortcuts
            .iter_mut()
            .filter_map(|(mode, runtime)| {
                runtime
                    .handle_modifiers(pressed)
                    .map(|event| (event, *mode))
            })
            .collect()
    }
}

/// Escape as a global shortcut. Other apps do not receive the keys in `taken`.
#[derive(Debug, Default)]
pub struct DictationCancelKeys {
    taken: Vec<Shortcut>,
    release_by: Option<Instant>,
}

impl DictationCancelKeys {
    /// The press that cancels also ends the dictation. The key stays taken
    /// until it is let go, or its repeats would reach the app in front.
    pub fn pressed(&mut self, now: Instant) {
        self.release_by = Some(now + DICTATION_CANCEL_KEY_HOLD);
    }

    pub fn released(&mut self) {
        self.release_by = None;
    }

    /// The time after which `update` is due even if nothing happens.
    pub fn wait(&self, now: Instant) -> Option<Duration> {
        self.release_by
            .map(|release_by| release_by.saturating_duration_since(now))
    }

    /// Takes the `wanted` keys and gives back the others. A callback returns
    /// whether it worked; what failed is tried again on the next update.
    pub fn update(
        &mut self,
        wanted: &[Shortcut],
        now: Instant,
        mut register: impl FnMut(Shortcut) -> bool,
        mut unregister: impl FnMut(Shortcut) -> bool,
    ) {
        if self.release_by.is_some_and(|release_by| now >= release_by) {
            self.release_by = None;
        }
        if self.release_by.is_none() {
            self.taken
                .retain(|key| wanted.contains(key) || !unregister(*key));
        }
        for key in wanted {
            if !self.taken.contains(key) && register(*key) {
                self.taken.push(*key);
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DictationMicrophoneInput {
    pub slot: MicrophoneSlot,
    pub device: CaptureMicrophoneEntry,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DictationSlotFailure {
    pub slot: MicrophoneSlot,
    pub error: String,
}

#[derive(Debug)]
pub struct DictationMixSession {
    mixer: MicrophoneMixer,
    active_slots: BTreeSet<MicrophoneSlot>,
    started_inputs: BTreeMap<MicrophoneSlot, CaptureMicrophoneEntry>,
    failures: BTreeMap<MicrophoneSlot, String>,
    finished: bool,
}

impl DictationMixSession {
    pub fn new(
        base_time: DateTime<Utc>,
        target_sample_rate: u32,
        expected_slots: impl IntoIterator<Item = MicrophoneSlot>,
    ) -> Self {
        Self {
            mixer: MicrophoneMixer::with_mode(
                target_sample_rate,
                base_time,
                MicrophoneMixMode::Priority,
            ),
            active_slots: expected_slots.into_iter().collect(),
            started_inputs: BTreeMap::new(),
            failures: BTreeMap::new(),
            finished: false,
        }
    }

    pub fn mark_started(&mut self, input: DictationMicrophoneInput) {
        if self.finished {
            return;
        }
        self.active_slots.insert(input.slot);
        self.failures.remove(&input.slot);
        self.started_inputs.insert(input.slot, input.device);
    }

    pub fn mark_failed(&mut self, slot: MicrophoneSlot, error: String) -> Vec<AudioFrame> {
        if self.finished {
            return Vec::new();
        }
        self.active_slots.remove(&slot);
        self.failures.entry(slot).or_insert(error);
        let active_slots = self.active_slots();
        self.mixer.drain(&active_slots)
    }

    pub fn push_frame(
        &mut self,
        slot: MicrophoneSlot,
        input_sample_rate: u32,
        frame: AudioFrame,
    ) -> Vec<AudioFrame> {
        if self.finished || !self.active_slots.contains(&slot) {
            return Vec::new();
        }
        let active_slots = self.active_slots();
        self.mixer
            .push_frame(slot, input_sample_rate, frame, &active_slots)
    }

    pub fn finish(&mut self) -> Vec<AudioFrame> {
        if self.finished {
            return Vec::new();
        }
        self.finished = true;
        self.mixer.flush()
    }

    pub fn active_slots(&self) -> Vec<MicrophoneSlot> {
        self.active_slots.iter().copied().collect()
    }

    pub fn started_inputs(&self) -> Vec<DictationMicrophoneInput> {
        self.started_inputs
            .iter()
            .map(|(slot, device)| DictationMicrophoneInput {
                slot: *slot,
                device: device.clone(),
            })
            .collect()
    }

    pub fn failures(&self) -> Vec<DictationSlotFailure> {
        self.failures
            .iter()
            .map(|(slot, error)| DictationSlotFailure {
                slot: *slot,
                error: error.clone(),
            })
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct DictationRecording {
    pub samples: Vec<f32>,
    pub sample_rate: u32,
    pub started_at: DateTime<Utc>,
    pub ended_at: DateTime<Utc>,
    pub microphone_inputs: Vec<DictationMicrophoneInput>,
}

impl DictationRecording {
    /// Why there is nothing to type. A tap on the shortcut can end before the
    /// microphone delivers anything, so only a longer recording blames it.
    pub fn failure_without_speech(&self) -> DictationFailure {
        let long_enough = self.ended_at - self.started_at >= chrono::Duration::seconds(1);
        match microphone_names(&self.microphone_inputs) {
            Some(names) if long_enough && is_silent(&self.samples) => {
                DictationFailure::no_sound(&names)
            }
            _ => DictationFailure::no_speech(),
        }
    }

    /// Whether canceling leaves this recording in Activity.
    pub fn is_kept_when_canceled(&self, settings: &AppSettings) -> bool {
        !settings.discard_transcript_audio
            && self.samples.len() as u64
                >= DICTATION_KEPT_WHEN_CANCELED.as_secs() * u64::from(self.sample_rate)
            && !should_skip_low_signal_audio(&self.samples)
    }
}

/// A working microphone picks up some noise even in a quiet room.
fn is_silent(samples: &[f32]) -> bool {
    dbfs_from_samples(samples) <= MIC_NONZERO_DBFS
}

fn microphone_names(inputs: &[DictationMicrophoneInput]) -> Option<String> {
    let names = inputs
        .iter()
        .map(|input| input.device.label.as_str())
        .filter(|label| !label.is_empty())
        .collect::<Vec<_>>();
    (!names.is_empty()).then(|| names.join(" + "))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DictationProcessOutcome {
    Typed(String),
    NoSpeech,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DictationCaptureResult {
    pub operation_id: u64,
    pub settings: AppSettings,
    pub recording: DictationRecording,
    pub failures: Vec<DictationSlotFailure>,
}

/// What a canceled dictation leaves to do.
#[derive(Debug, Clone, PartialEq)]
pub enum CanceledDictation {
    /// Nothing, or what the thread that archives the recording does when it
    /// learns of the cancel.
    Ended { kept: bool },
    /// The recording has to be archived and listed in Activity.
    Recorded(Box<DictationCaptureResult>),
    /// The archive has to be listed in Activity, or removed.
    Archived(Box<CanceledArchive>),
}

#[derive(Debug, Clone, PartialEq)]
pub struct CanceledArchive {
    pub archive: RecordedChunk,
    pub settings: AppSettings,
    pub kept: bool,
}

impl CanceledDictation {
    pub fn is_kept(&self) -> bool {
        match self {
            Self::Ended { kept } => *kept,
            Self::Recorded(_) => true,
            Self::Archived(canceled) => canceled.kept,
        }
    }
}

/// A recording that ended and is being transcribed.
#[derive(Debug)]
struct Processing {
    operation_id: u64,
    settings: AppSettings,
    kept_when_canceled: bool,
    archive: Option<RecordedChunk>,
    /// The transcript or the failure is there, so a cancel only stops the
    /// typing.
    has_result: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub enum DictationCaptureHealth {
    Healthy,
    Degraded {
        active_slots: Vec<MicrophoneSlot>,
        failures: Vec<DictationSlotFailure>,
    },
    Exhausted(Box<DictationCaptureResult>),
}

/// A toggle recording ended by itself, at the time limit or without a
/// microphone, so the press that was meant to end it must not do anything else.
#[derive(Debug, Clone, Copy)]
enum LatePress {
    WhileTranscribing,
    Until(Instant),
}

/// Whether the microphone of this recording picks up anything.
#[derive(Debug, Default)]
struct Hearing {
    checked_samples: usize,
    heard: bool,
    silent: bool,
}

pub struct DictationRuntime<B: AudioInputBackend + Default> {
    capture: MultiCaptureRuntime<B>,
    mix_session: Option<Arc<Mutex<DictationMixSession>>>,
    stage: DictationStage,
    last_press: Option<Instant>,
    samples: Arc<Mutex<Vec<f32>>>,
    hearing: Hearing,
    settings_snapshot: Option<AppSettings>,
    started_at: Option<DateTime<Utc>>,
    next_recording_id: u64,
    active_recording_id: Option<u64>,
    capture_claimed: bool,
    processing: Option<Processing>,
    /// The dictation before the newest one, while its text is still worked on.
    earlier: Option<Processing>,
    postponed_message: Option<String>,
    stop_cue_armed: bool,
    hotkey_pressed: [bool; 3],
    active_hotkey: Option<DictationHotkeyMode>,
    late_press: Option<LatePress>,
}

impl<B: AudioInputBackend + Default> Default for DictationRuntime<B> {
    fn default() -> Self {
        Self {
            capture: MultiCaptureRuntime::default(),
            mix_session: None,
            stage: DictationStage::Idle,
            last_press: None,
            samples: Arc::new(Mutex::new(Vec::new())),
            hearing: Hearing::default(),
            settings_snapshot: None,
            started_at: None,
            next_recording_id: 1,
            active_recording_id: None,
            capture_claimed: false,
            processing: None,
            earlier: None,
            postponed_message: None,
            stop_cue_armed: false,
            hotkey_pressed: [false; 3],
            active_hotkey: None,
            late_press: None,
        }
    }
}

impl<B: AudioInputBackend + Default> DictationRuntime<B> {
    pub fn reset_hotkeys(&mut self) {
        self.hotkey_pressed = [false; 3];
        self.active_hotkey = None;
    }

    pub fn handle_hotkey_event(
        &mut self,
        event: DictationShortcutEvent,
        mode: DictationHotkeyMode,
    ) -> DictationAction {
        self.handle_hotkey_event_at(event, mode, Instant::now())
    }

    pub fn handle_hotkey_event_at(
        &mut self,
        event: DictationShortcutEvent,
        mode: DictationHotkeyMode,
        now: Instant,
    ) -> DictationAction {
        let pressed = event == DictationShortcutEvent::Pressed;
        let was_pressed = &mut self.hotkey_pressed[mode.index()];
        if *was_pressed == pressed {
            return DictationAction::Ignore;
        }
        *was_pressed = pressed;
        if pressed {
            let late = match self.late_press.take() {
                Some(LatePress::WhileTranscribing) => true,
                Some(LatePress::Until(end)) => now < end,
                None => false,
            };
            if late && mode == DictationHotkeyMode::Toggle {
                return DictationAction::Ignore;
            }
        }

        // Releasing a hold key must never stop a recording started by toggle,
        // and an unrelated hotkey must not take over an active recording.
        if self.stage == DictationStage::Recording && self.active_hotkey != Some(mode) {
            if pressed
                && (self.active_hotkey, mode)
                    == (Some(DictationHotkeyMode::Hold), DictationHotkeyMode::Enhanced)
                && let Some(settings) = &mut self.settings_snapshot
                && adds_main_key(
                    &settings.dictation_shortcut,
                    &settings.enhance_prompt_shortcut,
                )
            {
                settings.dictation_enhance_prompt = true;
                self.active_hotkey = Some(mode);
                return DictationAction::EnhanceRecording;
            }
            return DictationAction::Ignore;
        }
        let action = if mode == DictationHotkeyMode::Toggle {
            if !pressed {
                return DictationAction::Ignore;
            }
            self.toggle_recording()
        } else {
            self.handle_shortcut_event(event)
        };
        if action == DictationAction::StartRecording {
            self.active_hotkey = Some(mode);
        }
        action
    }

    pub fn handle_press_at(&mut self, now: Instant) -> DictationAction {
        if self
            .last_press
            .is_some_and(|last| now.saturating_duration_since(last) < DICTATION_PRESS_DEBOUNCE)
        {
            self.last_press = Some(now);
            return DictationAction::Ignore;
        }
        self.last_press = Some(now);

        self.toggle_recording()
    }

    fn toggle_recording(&mut self) -> DictationAction {
        if self.stage == DictationStage::Recording {
            self.stage = DictationStage::Transcribing;
            DictationAction::StopAndTranscribe
        } else if self.make_room_for_recording() {
            DictationAction::StartRecording
        } else {
            DictationAction::Ignore
        }
    }

    /// Goes to the recording stage. A dictation that is being transcribed goes
    /// on beside it, but only one.
    fn make_room_for_recording(&mut self) -> bool {
        match self.stage {
            DictationStage::Idle => {}
            DictationStage::Transcribing if self.earlier.is_none() && self.processing.is_some() => {
                let earlier = self.processing.take();
                self.clear_capture_state();
                self.earlier = earlier;
            }
            _ => return false,
        }
        self.stage = DictationStage::Recording;
        true
    }

    pub fn handle_shortcut_event(&mut self, event: DictationShortcutEvent) -> DictationAction {
        match event {
            DictationShortcutEvent::Pressed if self.make_room_for_recording() => {
                self.stop_cue_armed = true;
                DictationAction::StartRecording
            }
            DictationShortcutEvent::Released if self.stop_cue_armed => {
                self.stop_cue_armed = false;
                if self.stage == DictationStage::Recording {
                    self.stage = DictationStage::Transcribing;
                    DictationAction::StopAndTranscribe
                } else {
                    DictationAction::PlayStopCue
                }
            }
            _ => DictationAction::Ignore,
        }
    }

    pub fn stage(&self) -> DictationStage {
        self.stage
    }

    /// Whether letting go of a key ends the recording. Typing resets what the
    /// system knows about the keys, which would look like letting go.
    pub fn is_held_open(&self) -> bool {
        self.stage == DictationStage::Recording && self.held_hotkey().is_some()
    }

    /// The hotkey that started this dictation, while its keys are down.
    pub fn held_hotkey(&self) -> Option<DictationHotkeyMode> {
        self.active_hotkey
            .filter(|mode| self.hotkey_pressed[mode.index()])
    }

    pub fn payload(&self, error: Option<String>) -> DictationStatePayload {
        DictationStatePayload {
            state: self.stage,
            error,
        }
    }

    pub fn start_recording(&mut self, config: AudioInputConfig) -> Result<u64, String> {
        self.start_recording_with_frame_handler(config, |_| {})
    }

    pub fn start_recording_with_frame_handler<F>(
        &mut self,
        config: AudioInputConfig,
        mut on_frame: F,
    ) -> Result<u64, String>
    where
        F: FnMut(&AudioFrame) + Send + 'static,
    {
        let input = DictationMicrophoneInput {
            slot: MicrophoneSlot::Primary,
            device: CaptureMicrophoneEntry {
                id: config.device_id.clone(),
                label: config
                    .label_hint
                    .clone()
                    .unwrap_or_else(|| config.device_id.clone()),
                core_audio_uid: config.core_audio_uid.clone(),
            },
        };
        let operation_id = self.begin_recording(
            AppSettings::default(),
            Utc::now(),
            [MicrophoneSlot::Primary],
        )?;
        if let Err(error) =
            self.start_slot_with_frame_handler(operation_id, input, config, move |frame| {
                on_frame(frame)
            })
        {
            self.mark_slot_start_failed(operation_id, MicrophoneSlot::Primary, error.clone());
            return Err(error);
        }
        Ok(operation_id)
    }

    pub fn start_recording_with_processor<P, F>(
        &mut self,
        settings: AppSettings,
        input: DictationMicrophoneInput,
        config: AudioInputConfig,
        processor: P,
        on_frame: F,
    ) -> Result<u64, String>
    where
        P: AudioFrameProcessor + 'static,
        F: FnMut(&AudioFrame) + Send + 'static,
    {
        let slot = input.slot;
        let operation_id = self.begin_recording(settings, Utc::now(), [slot])?;
        if let Err(error) =
            self.start_slot_with_processor(operation_id, input, config, processor, on_frame)
        {
            self.mark_slot_start_failed(operation_id, slot, error.clone());
            return Err(error);
        }
        Ok(operation_id)
    }

    pub fn begin_recording(
        &mut self,
        settings: AppSettings,
        base_time: DateTime<Utc>,
        expected_slots: impl IntoIterator<Item = MicrophoneSlot>,
    ) -> Result<u64, String> {
        if self.stage != DictationStage::Recording {
            return Err("dictation is not ready to record".to_string());
        }
        if self.active_recording_id.is_some() {
            return Err("dictation capture is already active".to_string());
        }
        let expected_slots = expected_slots.into_iter().collect::<Vec<_>>();
        if expected_slots.is_empty() {
            return Err("dictation requires at least one microphone slot".to_string());
        }
        self.capture.stop_all();
        self.samples
            .lock()
            .map_err(|error| error.to_string())?
            .clear();
        let operation_id = self.next_recording_id;
        self.next_recording_id = self.next_recording_id.saturating_add(1);
        self.mix_session = Some(Arc::new(Mutex::new(DictationMixSession::new(
            base_time,
            16_000,
            expected_slots,
        ))));
        self.settings_snapshot = Some(settings);
        self.started_at = Some(base_time);
        self.active_recording_id = Some(operation_id);
        self.capture_claimed = false;
        self.hearing = Hearing::default();
        Ok(operation_id)
    }

    fn start_slot_with_frame_handler<F>(
        &mut self,
        operation_id: u64,
        input: DictationMicrophoneInput,
        config: AudioInputConfig,
        mut on_frame: F,
    ) -> Result<(), String>
    where
        F: FnMut(&AudioFrame) + Send + 'static,
    {
        if !self.capture_is_open(operation_id) {
            return Err("dictation operation is unavailable".to_string());
        }
        let sample_rate = config
            .sample_rate
            .filter(|sample_rate| *sample_rate > 0)
            .ok_or_else(|| "dictation requires a valid sample rate".to_string())?;
        let slot = input.slot;
        let mix_session = self
            .mix_session
            .as_ref()
            .cloned()
            .ok_or_else(|| "dictation mix session is unavailable".to_string())?;
        let samples = self.samples.clone();
        self.capture
            .start_slot(slot, config, move |frame| {
                let mixed = mix_session
                    .lock()
                    .map(|mut session| session.push_frame(slot, sample_rate, frame))
                    .unwrap_or_default();
                for frame in mixed {
                    if let Ok(mut samples) = samples.lock() {
                        samples.extend_from_slice(&frame.samples);
                    }
                    on_frame(&frame);
                }
            })
            .map_err(|error| error.to_string())?;
        self.mark_slot_started(operation_id, input)
    }

    pub fn start_slot_with_processor<P, F>(
        &mut self,
        operation_id: u64,
        input: DictationMicrophoneInput,
        config: AudioInputConfig,
        processor: P,
        mut on_frame: F,
    ) -> Result<(), String>
    where
        P: AudioFrameProcessor + 'static,
        F: FnMut(&AudioFrame) + Send + 'static,
    {
        if !self.capture_is_open(operation_id) {
            return Err("dictation operation is unavailable".to_string());
        }
        let sample_rate = config
            .sample_rate
            .filter(|sample_rate| *sample_rate > 0)
            .ok_or_else(|| "dictation requires a valid sample rate".to_string())?;
        let slot = input.slot;
        let mix_session = self
            .mix_session
            .as_ref()
            .cloned()
            .ok_or_else(|| "dictation mix session is unavailable".to_string())?;
        let samples = self.samples.clone();
        self.capture
            .start_slot_processed(slot, config, processor, move |frame| {
                let mixed = mix_session
                    .lock()
                    .map(|mut session| session.push_frame(slot, sample_rate, frame))
                    .unwrap_or_default();
                for frame in mixed {
                    if let Ok(mut samples) = samples.lock() {
                        samples.extend_from_slice(&frame.samples);
                    }
                    on_frame(&frame);
                }
            })
            .map_err(|error| error.to_string())?;
        self.mark_slot_started(operation_id, input)
    }

    pub fn open_capture_sample_rate(&self, config: &AudioInputConfig) -> Option<u32> {
        self.capture
            .open_device_sample_rate(config)
            .filter(|sample_rate| *sample_rate > 0)
    }

    /// Deliver this slot from the physical microphone that is already open.
    /// No second device stream and no second voice-leveling pass are created.
    pub fn attach_shared_slot<F>(
        &mut self,
        operation_id: u64,
        input: DictationMicrophoneInput,
        config: AudioInputConfig,
        mut on_frame: F,
    ) -> Result<(), String>
    where
        F: FnMut(&AudioFrame) + Send + 'static,
    {
        if !self.capture_is_open(operation_id) {
            return Err("dictation operation is unavailable".to_string());
        }
        let sample_rate = self
            .open_capture_sample_rate(&config)
            .or(config.sample_rate)
            .filter(|sample_rate| *sample_rate > 0)
            .ok_or_else(|| "dictation requires a valid sample rate".to_string())?;
        let slot = input.slot;
        let mix_session = self
            .mix_session
            .as_ref()
            .cloned()
            .ok_or_else(|| "dictation mix session is unavailable".to_string())?;
        let samples = self.samples.clone();
        self.capture
            .attach_slot(slot, &config, move |frame| {
                let mixed = mix_session
                    .lock()
                    .map(|mut session| session.push_frame(slot, sample_rate, frame))
                    .unwrap_or_default();
                for frame in mixed {
                    if let Ok(mut samples) = samples.lock() {
                        samples.extend_from_slice(&frame.samples);
                    }
                    on_frame(&frame);
                }
            })
            .map_err(|error| error.to_string())?;
        self.mark_slot_started(operation_id, input)
    }

    fn mark_slot_started(
        &mut self,
        operation_id: u64,
        input: DictationMicrophoneInput,
    ) -> Result<(), String> {
        if !self.capture_is_open(operation_id) {
            return Err("dictation operation is unavailable".to_string());
        }
        self.mix_session
            .as_ref()
            .ok_or_else(|| "dictation mix session is unavailable".to_string())?
            .lock()
            .map_err(|error| error.to_string())?
            .mark_started(input);
        Ok(())
    }

    pub fn mark_slot_start_failed(
        &mut self,
        operation_id: u64,
        slot: MicrophoneSlot,
        error: String,
    ) -> bool {
        if !self.capture_is_open(operation_id) {
            return false;
        }
        self.capture.stop_slot(slot);
        let Some(session) = self.mix_session.as_ref() else {
            return false;
        };
        let Ok(mut session) = session.lock() else {
            return false;
        };
        let drained = session.mark_failed(slot, error);
        drop(session);
        self.append_frames(drained);
        true
    }

    pub fn active_slots(&self, operation_id: u64) -> Vec<MicrophoneSlot> {
        if !self.capture_is_open(operation_id) {
            return Vec::new();
        }
        self.mix_session
            .as_ref()
            .and_then(|session| session.lock().ok().map(|session| session.active_slots()))
            .unwrap_or_default()
    }

    pub fn poll_capture_health(&mut self, operation_id: u64) -> Option<DictationCaptureHealth> {
        if !self.capture_is_open(operation_id) {
            return None;
        }
        let known_failures = self
            .mix_session
            .as_ref()?
            .lock()
            .ok()?
            .failures()
            .into_iter()
            .map(|failure| failure.slot)
            .collect::<BTreeSet<_>>();
        let new_failures = self
            .capture
            .diagnostics()
            .into_iter()
            .filter_map(|diagnostic| {
                (!known_failures.contains(&diagnostic.slot))
                    .then_some((diagnostic.slot, diagnostic.runtime_error?))
            })
            .collect::<Vec<_>>();
        if new_failures.is_empty() {
            return Some(DictationCaptureHealth::Healthy);
        }
        for (slot, error) in new_failures {
            self.mark_slot_start_failed(operation_id, slot, error);
        }
        let active_slots = self.active_slots(operation_id);
        let failures = self.mix_session.as_ref()?.lock().ok()?.failures();
        if active_slots.is_empty() {
            self.stage = DictationStage::Transcribing;
            self.expect_late_press();
            self.take_capture_result(operation_id, DictationStage::Transcribing)
                .and_then(Result::ok)
                .map(Box::new)
                .map(DictationCaptureHealth::Exhausted)
        } else {
            Some(DictationCaptureHealth::Degraded {
                active_slots,
                failures,
            })
        }
    }

    /// Listens to what was recorded since the last call. Returns whether
    /// `listening_message` changed: it names a silent microphone until the
    /// first sound.
    pub fn poll_silence(&mut self, operation_id: u64) -> bool {
        if self.hearing.heard || !self.capture_is_open(operation_id) {
            return false;
        }
        let Ok(samples) = self.samples.lock() else {
            return false;
        };
        self.hearing.heard = !is_silent(&samples[self.hearing.checked_samples..]);
        self.hearing.checked_samples = samples.len();
        let silent = !self.hearing.heard && samples.len() >= DICTATION_SILENT_SAMPLES;
        std::mem::replace(&mut self.hearing.silent, silent) != silent
    }

    pub fn stop_recording(&mut self) -> Result<DictationCaptureResult, String> {
        if self.stage != DictationStage::Transcribing {
            return Err("dictation is not ready to transcribe".to_string());
        }
        let operation_id = self
            .active_recording_id
            .ok_or_else(|| "dictation operation is unavailable".to_string())?;
        self.take_capture_result(operation_id, DictationStage::Transcribing)
            .ok_or_else(|| "dictation capture was already finalized".to_string())?
    }

    /// Ends a recording that nobody ended, as at the time limit.
    pub fn stop_if_recording(
        &mut self,
        operation_id: u64,
    ) -> Option<Result<DictationCaptureResult, String>> {
        if self.stage != DictationStage::Recording
            || self.active_recording_id != Some(operation_id)
            || self.capture_claimed
        {
            return None;
        }
        self.stop_cue_armed = false;
        self.stage = DictationStage::Transcribing;
        self.expect_late_press();
        self.take_capture_result(operation_id, DictationStage::Transcribing)
    }

    fn expect_late_press(&mut self) {
        if self.active_hotkey == Some(DictationHotkeyMode::Toggle) {
            self.late_press = Some(LatePress::WhileTranscribing);
        }
    }

    fn take_capture_result(
        &mut self,
        operation_id: u64,
        next_stage: DictationStage,
    ) -> Option<Result<DictationCaptureResult, String>> {
        if self.active_recording_id != Some(operation_id) || self.capture_claimed {
            return None;
        }
        self.capture_claimed = true;
        self.stop_cue_armed = false;
        self.stage = next_stage;
        self.capture.stop_all();
        let session = match self.mix_session.take() {
            Some(session) => session,
            None => return Some(Err("dictation mix session is unavailable".to_string())),
        };
        let (tail, microphone_inputs, failures) = match session.lock() {
            Ok(mut session) => (
                session.finish(),
                session.started_inputs(),
                session.failures(),
            ),
            Err(error) => return Some(Err(error.to_string())),
        };
        self.append_frames(tail);
        Some(self.build_capture_result(operation_id, microphone_inputs, failures))
    }

    fn build_capture_result(
        &mut self,
        operation_id: u64,
        microphone_inputs: Vec<DictationMicrophoneInput>,
        failures: Vec<DictationSlotFailure>,
    ) -> Result<DictationCaptureResult, String> {
        let ended_at = Utc::now();
        let started_at = self.started_at.take().unwrap_or_else(|| {
            ended_at
                - chrono::Duration::milliseconds(
                    (self
                        .samples
                        .lock()
                        .map(|samples| samples.len())
                        .unwrap_or_default() as i64
                        * 1_000)
                        / 16_000,
                )
        });
        let samples = std::mem::take(&mut *self.samples.lock().map_err(|error| error.to_string())?);
        let settings = self
            .settings_snapshot
            .clone()
            .ok_or_else(|| "dictation settings snapshot is unavailable".to_string())?;
        let recording = DictationRecording {
            samples,
            sample_rate: 16_000,
            started_at,
            ended_at,
            microphone_inputs,
        };
        self.processing = Some(Processing {
            operation_id,
            settings: settings.clone(),
            kept_when_canceled: recording.is_kept_when_canceled(&settings),
            archive: None,
            has_result: false,
        });
        Ok(DictationCaptureResult {
            operation_id,
            settings,
            recording,
            failures,
        })
    }

    fn append_frames(&self, frames: Vec<AudioFrame>) {
        if let Ok(mut samples) = self.samples.lock() {
            for frame in frames {
                samples.extend_from_slice(&frame.samples);
            }
        }
    }

    fn capture_is_open(&self, operation_id: u64) -> bool {
        self.active_recording_id == Some(operation_id)
            && self.stage == DictationStage::Recording
            && !self.capture_claimed
    }

    /// Ends the newest dictation. The one before it becomes the newest again.
    pub fn finish(&mut self) {
        self.capture.stop_all();
        self.stop_cue_armed = false;
        if self.late_press.is_some() {
            self.late_press = Some(LatePress::Until(Instant::now() + DICTATION_LATE_PRESS));
        }
        self.clear_capture_state();
        self.processing = self.earlier.take();
        self.active_recording_id = self.processing.as_ref().map(|it| it.operation_id);
        self.capture_claimed = self.processing.is_some();
        self.stage = if self.processing.is_some() {
            DictationStage::Transcribing
        } else {
            DictationStage::Idle
        };
    }

    /// Whether the texts of all earlier dictations are typed.
    pub fn is_turn(&self, operation_id: u64) -> bool {
        self.earlier
            .as_ref()
            .is_none_or(|earlier| earlier.operation_id == operation_id)
    }

    /// Keeps a message for later when the bubble belongs to a recording now.
    pub fn postpone_message(&mut self, message: &str) -> bool {
        let recording = self.stage == DictationStage::Recording;
        if recording {
            self.postponed_message = Some(message.into());
        }
        recording
    }

    pub fn take_postponed_message(&mut self) -> Option<String> {
        (self.stage != DictationStage::Recording)
            .then(|| self.postponed_message.take())
            .flatten()
    }

    /// The newest dictation: the one that is recorded, or else the last one that
    /// is transcribed. Only this one may use the bubble and the subtitles.
    pub fn current_operation_id(&self) -> Option<u64> {
        self.active_recording_id
    }

    /// Applies a mode chosen while recording to that recording. Returns false
    /// when the choice only counts from the next one.
    pub fn change_output_mode(&mut self, mode: &str) -> bool {
        if self.stage != DictationStage::Recording {
            return false;
        }
        match &mut self.settings_snapshot {
            Some(settings) if !settings.dictation_enhance_prompt => {
                settings.dictation_mode = mode.into();
                true
            }
            _ => false,
        }
    }

    /// Like `change_output_mode`, for the translation in `settings`.
    pub fn change_translation(&mut self, settings: &AppSettings) -> bool {
        if self.stage != DictationStage::Recording {
            return false;
        }
        let Some(recording) = &mut self.settings_snapshot else {
            return false;
        };
        recording.dictation_translation_enabled = settings.dictation_translation_enabled;
        recording.dictation_translation_language = settings.dictation_translation_language;
        true
    }

    /// What the bubble says about this recording, or `None` before its settings
    /// and microphones are known.
    pub fn listening_message(&self) -> Option<String> {
        self.describe_recording(None)
    }

    /// Like `listening_message`, right after a choice of mode. It then names
    /// "As spoken" too, so the name in the bubble does not just disappear.
    pub fn chosen_mode_message(&self) -> Option<String> {
        let settings = self.settings_snapshot.as_ref()?;
        let as_spoken = settings
            .dictation_output_mode()
            .is_none()
            .then(|| settings.output_mode_name(&settings.dictation_mode));
        self.describe_recording(as_spoken)
    }

    fn describe_recording(&self, as_spoken: Option<String>) -> Option<String> {
        let settings = self.settings_snapshot.as_ref()?;
        let session = self.mix_session.as_ref()?.lock().ok()?;
        if self.hearing.silent && as_spoken.is_none() {
            let active_slots = session.active_slots();
            let mut inputs = session.started_inputs();
            inputs.retain(|input| active_slots.contains(&input.slot));
            if let Some(names) = microphone_names(&inputs) {
                return Some(format!("Listening · No sound from {names}"));
            }
        }
        let microphone = match session.active_slots().as_slice() {
            _ if session.failures().is_empty() => None,
            [MicrophoneSlot::Primary] => Some("Primary mic only"),
            [MicrophoneSlot::Secondary] => Some("Secondary mic only"),
            _ => None,
        };
        let notes = [microphone, as_spoken.as_deref()]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" · ");
        let note = (!notes.is_empty()).then_some(notes.as_str());
        Some(dictation_step_message("Listening", note, settings))
    }

    pub fn is_operation_active(&self, operation_id: u64) -> bool {
        self.is_earlier(operation_id)
            || self.active_recording_id == Some(operation_id) && self.stage != DictationStage::Idle
    }

    fn is_earlier(&self, operation_id: u64) -> bool {
        self.earlier
            .as_ref()
            .is_some_and(|earlier| earlier.operation_id == operation_id)
    }

    /// Ends the dictation before the newest one, and nothing of the newest.
    fn end_earlier(&mut self, operation_id: u64) -> bool {
        self.is_earlier(operation_id) && self.earlier.take().is_some()
    }

    pub fn finish_if_active(&mut self, operation_id: u64) -> bool {
        if self.end_earlier(operation_id) {
            return true;
        }
        if !self.is_operation_active(operation_id) {
            return false;
        }
        self.finish();
        true
    }

    pub fn fail_if_active(&mut self, operation_id: u64) -> bool {
        if self.end_earlier(operation_id) {
            return true;
        }
        if !self.is_operation_active(operation_id) {
            return false;
        }
        self.fail();
        true
    }

    /// Hands over the archive of a recording that is being transcribed. Returns
    /// false when it was canceled meanwhile, and the caller takes care of it.
    pub fn archived(&mut self, operation_id: u64, archive: RecordedChunk) -> bool {
        self.processing_of(operation_id)
            .map(|processing| processing.archive = Some(archive))
            .is_some()
    }

    /// Returns false when the dictation was canceled, so that its result does
    /// not count any more.
    pub fn claim_result(&mut self, operation_id: u64) -> bool {
        self.processing_of(operation_id)
            .map(|processing| processing.has_result = true)
            .is_some()
    }

    fn processing_of(&mut self, operation_id: u64) -> Option<&mut Processing> {
        [&mut self.processing, &mut self.earlier]
            .into_iter()
            .flatten()
            .find(|processing| processing.operation_id == operation_id)
    }

    pub fn cancel_active(&mut self) -> bool {
        self.cancel().is_some()
    }

    /// Cancels the newest dictation. Returns `None` when there is none.
    pub fn cancel(&mut self) -> Option<CanceledDictation> {
        if self.stage == DictationStage::Idle {
            return None;
        }
        let recorded = self
            .active_recording_id
            .and_then(|id| self.take_capture_result(id, DictationStage::Transcribing))
            .and_then(Result::ok);
        let processing = self.processing.take();
        self.late_press = None;
        self.finish();
        let kept = processing
            .as_ref()
            .is_some_and(|processing| processing.kept_when_canceled && !processing.has_result);
        Some(match (recorded, processing) {
            (Some(recorded), _) if kept => CanceledDictation::Recorded(Box::new(recorded)),
            (
                None,
                Some(Processing {
                    archive: Some(archive),
                    has_result: false,
                    settings,
                    ..
                }),
            ) => CanceledDictation::Archived(Box::new(CanceledArchive {
                archive,
                settings,
                kept,
            })),
            _ => CanceledDictation::Ended { kept },
        })
    }

    /// Ends like `finish`, but letting go of a hold shortcut still plays the stop
    /// cue.
    pub fn fail(&mut self) {
        let stop_cue_armed = self.stop_cue_armed;
        self.finish();
        self.stop_cue_armed = stop_cue_armed;
    }

    fn clear_capture_state(&mut self) {
        self.active_hotkey = None;
        self.mix_session = None;
        self.settings_snapshot = None;
        self.started_at = None;
        self.active_recording_id = None;
        self.capture_claimed = false;
        self.processing = None;
        if let Ok(mut samples) = self.samples.lock() {
            samples.clear();
        }
    }
}

pub fn shortcut_registration_change(
    previous_enabled: bool,
    previous_shortcut: &str,
    next_enabled: bool,
    next_shortcut: &str,
) -> ShortcutRegistrationChange {
    match (previous_enabled, next_enabled) {
        (false, false) => ShortcutRegistrationChange::Unchanged,
        (false, true) => ShortcutRegistrationChange::Register(next_shortcut.to_string()),
        (true, false) => ShortcutRegistrationChange::Unregister(previous_shortcut.to_string()),
        (true, true) if previous_shortcut == next_shortcut => ShortcutRegistrationChange::Unchanged,
        (true, true) => ShortcutRegistrationChange::Replace {
            previous: previous_shortcut.to_string(),
            next: next_shortcut.to_string(),
        },
    }
}

pub fn candidate_dictation_settings(
    previous: &AppSettings,
    patch: &SettingsPatch,
) -> Result<AppSettings, String> {
    let mut patch = patch.clone();
    normalize_dictation_patch(&mut patch)?;
    let mut candidate = previous.clone();
    candidate.apply_patch(patch);
    if candidate.dictation_enabled {
        if candidate.enhance_prompt_enabled {
            let enhanced = validate_dictation_shortcut(&candidate.enhance_prompt_shortcut)?;
            if modifier_shortcut(&enhanced)?.is_some() {
                return Err(
                    "Enhanced Prompt requires a shortcut with a main key, such as Ctrl+Alt+Space"
                        .into(),
                );
            }
        }
        let shortcuts = active_dictation_shortcuts(&candidate);
        for (index, (shortcut, action)) in shortcuts.iter().enumerate() {
            validate_dictation_shortcut(shortcut)?;
            for (other, other_action) in &shortcuts[..index] {
                let enhances_held = matches!(
                    (other_action, action),
                    (
                        ShortcutAction::Dictate(DictationHotkeyMode::Hold),
                        ShortcutAction::Dictate(DictationHotkeyMode::Enhanced)
                    )
                ) && adds_main_key(other, shortcut);
                if !enhances_held && dictation_shortcuts_overlap(shortcut, other)? {
                    return Err(format!(
                        "{} overlaps {}. Choose a different key combination.",
                        shortcut_label(&candidate, action),
                        shortcut_label(&candidate, other_action),
                    ));
                }
            }
        }
    }
    Ok(candidate)
}

fn shortcut_label(settings: &AppSettings, action: &ShortcutAction) -> String {
    match action {
        ShortcutAction::Dictate(DictationHotkeyMode::Hold) => "Hold-to-dictate shortcut".into(),
        ShortcutAction::Dictate(DictationHotkeyMode::Toggle) => "Toggle dictation shortcut".into(),
        ShortcutAction::Dictate(DictationHotkeyMode::Enhanced) => "Enhanced Prompt shortcut".into(),
        ShortcutAction::NextMode => "Next mode shortcut".into(),
        ShortcutAction::SelectMode(id) => format!("{} shortcut", settings.output_mode_name(id)),
    }
}

/// Every shortcut that Dictation listens for in other apps.
pub fn active_dictation_shortcuts(settings: &AppSettings) -> Vec<(String, ShortcutAction)> {
    use ShortcutAction::{Dictate, NextMode, SelectMode};
    if !settings.dictation_enabled {
        return Vec::new();
    }
    let mut shortcuts = vec![(
        settings.dictation_shortcut.clone(),
        Dictate(DictationHotkeyMode::Hold),
    )];
    if !settings.dictation_toggle_shortcut.is_empty() {
        shortcuts.push((
            settings.dictation_toggle_shortcut.clone(),
            Dictate(DictationHotkeyMode::Toggle),
        ));
    }
    if settings.enhance_prompt_enabled {
        shortcuts.push((
            settings.enhance_prompt_shortcut.clone(),
            Dictate(DictationHotkeyMode::Enhanced),
        ));
    }
    if !settings.mode_cycle_shortcut.is_empty() {
        shortcuts.push((settings.mode_cycle_shortcut.clone(), NextMode));
    }
    shortcuts.extend(
        settings
            .mode_shortcuts
            .iter()
            .map(|(id, shortcut)| (shortcut.clone(), SelectMode(id.clone()))),
    );
    shortcuts
}

/// The keys that cancel the dictation from another app: Escape, also together
/// with the modifiers of the shortcut that is `held`. None while WakeNote is
/// focused, where a menu or dialog in front takes the first Escape.
pub fn dictation_cancel_shortcuts(
    settings: &AppSettings,
    stage: DictationStage,
    app_focused: bool,
    held: Option<DictationHotkeyMode>,
) -> Vec<Shortcut> {
    if app_focused
        || !matches!(
            stage,
            DictationStage::Recording | DictationStage::Transcribing
        )
    {
        return Vec::new();
    }
    let active = active_dictation_shortcuts(settings);
    let modifiers = active
        .iter()
        .find(|(_, action)| held.is_some_and(|mode| *action == ShortcutAction::Dictate(mode)))
        .and_then(|(shortcut, _)| validate_dictation_shortcut(shortcut).ok())
        .map(|shortcut| {
            shortcut
                .split('+')
                .map(logical_modifier)
                .filter(|part| matches!(*part, "ctrl" | "alt" | "shift" | "cmd"))
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let mut keys = vec!["escape".to_string()];
    // Option+Command+Escape opens Force Quit.
    let force_quit = ["alt", "cmd"]
        .iter()
        .all(|part| modifiers.iter().any(|modifier| modifier == part));
    if !modifiers.is_empty() && !force_quit {
        keys.push(format!("{}+escape", modifiers.join("+")));
    }
    let used = active
        .iter()
        .filter_map(|(shortcut, _)| shortcut.parse::<Shortcut>().ok())
        .collect::<Vec<_>>();
    keys.iter()
        .filter_map(|key| key.parse::<Shortcut>().ok())
        .filter(|key| !used.contains(key))
        .collect()
}

pub fn dictation_shortcuts_overlap(left: &str, right: &str) -> Result<bool, String> {
    let left = validate_dictation_shortcut(left)?;
    let right = validate_dictation_shortcut(right)?;
    if left == right {
        return Ok(true);
    }
    // Opposite physical keys can be assigned independently.
    if matches!(
        modifier_shortcut(&left)?,
        Some(ModifierShortcut::Physical(_))
    ) && matches!(
        modifier_shortcut(&right)?,
        Some(ModifierShortcut::Physical(_))
    ) {
        return Ok(false);
    }
    for (required, other) in [(&left, &right), (&right, &left)] {
        if modifier_shortcut(required)?.is_some() {
            let other_parts = other.split('+').map(logical_modifier).collect::<Vec<_>>();
            if required
                .split('+')
                .map(logical_modifier)
                .all(|part| other_parts.contains(&part))
            {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

/// Whether `shortcut` is the modifiers of `held` and one main key. Holding the
/// modifiers starts a dictation, and the main key can then change it. With any
/// other modifier, the held shortcut would end before the main key.
fn adds_main_key(held: &str, shortcut: &str) -> bool {
    let held = held.split('+').map(logical_modifier).collect::<Vec<_>>();
    shortcut
        .rsplit_once('+')
        .is_some_and(|(modifiers, _)| modifiers.split('+').eq(held))
}

fn logical_modifier(part: &str) -> &str {
    part.strip_prefix("left")
        .or_else(|| part.strip_prefix("right"))
        .unwrap_or(part)
}

pub fn normalize_dictation_patch(patch: &mut SettingsPatch) -> Result<(), String> {
    if let Some(shortcut) = patch.dictation_shortcut.as_deref() {
        patch.dictation_shortcut = Some(validate_dictation_shortcut(shortcut)?);
    }
    if let Some(shortcut) = patch.dictation_toggle_shortcut.as_deref() {
        patch.dictation_toggle_shortcut = Some(if shortcut.trim().is_empty() {
            String::new()
        } else {
            validate_dictation_shortcut(shortcut)?
        });
    }
    if let Some(shortcut) = patch.enhance_prompt_shortcut.as_deref() {
        let normalized = validate_dictation_shortcut(shortcut)?;
        if modifier_shortcut(&normalized)?.is_some() {
            return Err("Enhanced Prompt requires a shortcut with a main key".into());
        }
        patch.enhance_prompt_shortcut = Some(normalized);
    }
    if let Some(shortcut) = &mut patch.mode_cycle_shortcut {
        *shortcut = normalize_mode_shortcut(shortcut)?;
    }
    for shortcut in patch
        .mode_shortcuts
        .iter_mut()
        .flat_map(|map| map.values_mut())
    {
        *shortcut = normalize_mode_shortcut(shortcut)?;
    }
    Ok(())
}

/// Blank clears the shortcut. Modifiers alone would switch modes while the user
/// is still on the way to another shortcut.
fn normalize_mode_shortcut(raw: &str) -> Result<String, String> {
    if raw.trim().is_empty() {
        return Ok(String::new());
    }
    let normalized = validate_dictation_shortcut(raw)?;
    if modifier_shortcut(&normalized)?.is_some() {
        return Err(
            "Mode shortcuts require a main key along with the modifiers, such as Ctrl+Alt+M".into(),
        );
    }
    Ok(normalized)
}

pub fn validate_dictation_shortcut(raw: &str) -> Result<String, String> {
    let parts = raw
        .split('+')
        .map(|part| part.trim().to_lowercase())
        .collect::<Vec<_>>();
    if parts.is_empty() || parts.iter().any(String::is_empty) {
        return Err("dictation shortcut cannot be empty".to_string());
    }

    if parts
        .iter()
        .any(|part| matches!(part.as_str(), "fn" | "function"))
    {
        return Err("the fn key is not supported for dictation shortcuts".to_string());
    }
    if parts.len() == 1
        && let Some(physical_modifier) = canonical_physical_modifier(&parts[0])
    {
        return Ok(physical_modifier.to_string());
    }
    if parts
        .iter()
        .any(|part| canonical_physical_modifier(part).is_some())
    {
        return Err("a physical modifier shortcut must be used alone".to_string());
    }

    let mut modifiers = Vec::new();
    let mut main_keys = Vec::new();
    for part in parts {
        let modifier = match part.as_str() {
            "ctrl" | "control" => Some("ctrl"),
            "alt" | "option" => Some("alt"),
            "shift" => Some("shift"),
            "cmd" | "command" | "meta" | "super" => Some("cmd"),
            _ => None,
        };
        if let Some(modifier) = modifier {
            if modifiers.contains(&modifier) {
                return Err(format!("duplicate dictation shortcut modifier: {modifier}"));
            }
            modifiers.push(modifier);
        } else {
            main_keys.push(part);
        }
    }
    modifiers.sort_by_key(|modifier| match *modifier {
        "ctrl" => 0,
        "alt" => 1,
        "shift" => 2,
        "cmd" => 3,
        _ => unreachable!(),
    });

    if main_keys.is_empty() && modifiers.len() >= 2 {
        return Ok(modifiers.join("+"));
    }
    if main_keys.len() != 1 {
        return Err("dictation shortcut must contain exactly one main key".to_string());
    }
    let main_key = main_keys[0].as_str();
    let normalized = modifiers
        .into_iter()
        .chain(std::iter::once(main_key))
        .collect::<Vec<_>>()
        .join("+");
    normalized
        .parse::<Shortcut>()
        .map_err(|error| format!("invalid dictation shortcut: {error}"))?;
    Ok(normalized)
}

fn canonical_physical_modifier(raw: &str) -> Option<&'static str> {
    match raw {
        "leftctrl" | "leftcontrol" | "ctrlleft" | "controlleft" => Some("leftctrl"),
        "rightctrl" | "rightcontrol" | "ctrlright" | "controlright" => Some("rightctrl"),
        "leftalt" | "leftoption" | "altleft" | "optionleft" => Some("leftalt"),
        "rightalt" | "rightoption" | "altright" | "optionright" => Some("rightalt"),
        "leftshift" | "shiftleft" => Some("leftshift"),
        "rightshift" | "shiftright" => Some("rightshift"),
        "leftcmd" | "leftcommand" | "cmdleft" | "commandleft" | "leftmeta" | "metaleft" => {
            Some("leftcmd")
        }
        "rightcmd" | "rightcommand" | "cmdright" | "commandright" | "rightmeta" | "metaright" => {
            Some("rightcmd")
        }
        _ => None,
    }
}

pub fn modifier_shortcut(raw: &str) -> Result<Option<ModifierShortcut>, String> {
    let normalized = validate_dictation_shortcut(raw)?;
    if let Some(key) = PhysicalModifierKey::from_canonical_name(&normalized) {
        return Ok(Some(ModifierShortcut::Physical(key)));
    }
    if normalized
        .split('+')
        .any(|part| !matches!(part, "ctrl" | "alt" | "shift" | "cmd"))
    {
        return Ok(None);
    }

    Ok(Some(ModifierShortcut::new(
        normalized.split('+').any(|part| part == "ctrl"),
        normalized.split('+').any(|part| part == "alt"),
        normalized.split('+').any(|part| part == "shift"),
        normalized.split('+').any(|part| part == "cmd"),
    )))
}

pub fn prepare_dictation_audio(
    samples: &[f32],
    source_rate: u32,
) -> Result<Option<Vec<f32>>, String> {
    if source_rate == 0 {
        return Err("dictation sample rate must be non-zero".to_string());
    }
    let samples = resample_linear(samples, source_rate, 16_000);
    if should_skip_low_signal_audio(&samples) {
        return Ok(None);
    }
    Ok(Some(samples))
}

pub fn archive_dictation_recording(
    recording: &DictationRecording,
    settings: &AppSettings,
    app_version: &str,
) -> Result<RecordedChunk, String> {
    let mut actual_inputs = recording.microphone_inputs.clone();
    actual_inputs.sort_by_key(|input| input.slot);
    let devices = actual_inputs
        .iter()
        .map(|input| input.device.clone())
        .collect::<Vec<_>>();
    if devices.is_empty() {
        return Err("dictation recording has no captured microphone".to_string());
    }
    let device_id = devices
        .iter()
        .map(|entry| entry.id.as_str())
        .collect::<Vec<_>>()
        .join("+");
    let device_name = devices
        .iter()
        .map(|entry| entry.label.as_str())
        .collect::<Vec<_>>()
        .join(" + ");
    let save_root = expand_user_path(&settings.save_root);
    let mut archive_settings = settings.clone();
    archive_settings.selected_model = settings.effective_dictation_model().to_string();
    Recorder::write_chunk(RecordingRequest {
        save_root: &save_root,
        settings: &archive_settings,
        samples: &recording.samples,
        sample_rate: recording.sample_rate,
        started_at: recording.started_at,
        ended_at: recording.ended_at,
        device_id: &device_id,
        device_name: &device_name,
        used_fallback_device: false,
        transcription_enabled: true,
        app_version,
        live_capture_chunk_id: None,
        source: ChunkSource::Microphone,
        source_label: Some("dictation"),
        microphone_inputs: Some(&devices),
    })
    .map_err(|error| error.to_string())
}

pub fn transcribe_dictation_recording<T: Transcriber>(
    recording: &DictationRecording,
    model_id: &str,
    language: TranscriptionLanguage,
    suppress_low_confidence_transcripts: bool,
    dictionary: &DictionaryContext,
    transcriber: T,
) -> Result<Option<String>, String> {
    transcribe_dictation_recording_execution(
        recording,
        model_id,
        language,
        &[language],
        suppress_low_confidence_transcripts,
        dictionary,
        transcriber,
    )
    .map(|execution| execution.map(|execution| execution.text))
    .map_err(|failure| failure.error)
}

pub fn transcribe_dictation_recording_execution<T: Transcriber>(
    recording: &DictationRecording,
    model_id: &str,
    language: TranscriptionLanguage,
    language_hints: &[TranscriptionLanguage],
    suppress_low_confidence_transcripts: bool,
    dictionary: &DictionaryContext,
    transcriber: T,
) -> Result<Option<TranscriptionExecution>, DictationFailure> {
    let Some(samples) = prepare_dictation_audio(&recording.samples, recording.sample_rate)
        .map_err(DictationFailure::transcription)?
    else {
        return Ok(None);
    };
    let path = next_temp_wav_path();
    write_dictation_wav(&path, &samples).map_err(DictationFailure::transcription)?;
    let result = transcriber
        .transcribe_execution(TranscriptionRequest {
            audio_path: &path,
            model_id,
            language,
            language_hints,
            dictionary,
        })
        .map_err(|error| DictationFailure::from(&error))
        .map(|mut execution| {
            execution.text = dictionary.correct(&execution.text);
            if suppress_low_confidence_transcripts
                && should_suppress_transcript_artifact(&execution.text)
            {
                execution.text = String::new();
            }
            (!execution.text.trim().is_empty()).then_some(execution)
        });
    let _ = std::fs::remove_file(&path);
    result
}

pub fn transcribe_and_type_dictation_recording<T, F>(
    recording: &DictationRecording,
    model_id: &str,
    language: TranscriptionLanguage,
    suppress_low_confidence_transcripts: bool,
    dictionary: &DictionaryContext,
    transcriber: T,
    type_text: F,
) -> Result<DictationProcessOutcome, String>
where
    T: Transcriber,
    F: FnOnce(&str) -> Result<(), String>,
{
    let Some(text) = transcribe_dictation_recording(
        recording,
        model_id,
        language,
        suppress_low_confidence_transcripts,
        dictionary,
        transcriber,
    )?
    else {
        return Ok(DictationProcessOutcome::NoSpeech);
    };
    type_text(&text)?;
    Ok(DictationProcessOutcome::Typed(text))
}

fn next_temp_wav_path() -> PathBuf {
    let id = NEXT_TEMP_WAV_ID.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "wakenote-dictation-{}-{id}.wav",
        std::process::id()
    ))
}

fn write_dictation_wav(path: &Path, samples: &[f32]) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 16_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).map_err(|error| error.to_string())?;
    for sample in samples {
        let value = (sample.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
        writer
            .write_sample(value)
            .map_err(|error| error.to_string())?;
    }
    writer.finalize().map_err(|error| error.to_string())
}
