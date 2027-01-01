use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::models::{ModelDescriptor, can_transcribe_meetings};
use crate::output_modes::{AS_SPOKEN_MODE, OutputMode};
use crate::tiny_asr::TINY_ASR_MODEL_ID;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AudioFormat {
    M4a,
    Mp3,
    Wav,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FloatingOverlayPosition {
    Off,
    TopLeft,
    Top,
    TopRight,
    BottomLeft,
    Bottom,
    BottomRight,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubtitleAnimation {
    Instant,
    #[default]
    Fade,
    Dissolve,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChatProvider {
    #[default]
    OpenRouter,
    Custom,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubtitleSourceMode {
    LiveTranscription,
    Dictation,
    #[default]
    Both,
}

pub const FLOATING_OVERLAY_FONT_SIZE_MIN_PX: u32 = 10;
pub const FLOATING_OVERLAY_FONT_SIZE_MAX_PX: u32 = 48;
pub const FLOATING_OVERLAY_BACKGROUND_OPACITY_MIN: u8 = 0;
pub const FLOATING_OVERLAY_BACKGROUND_OPACITY_MAX: u8 = 100;
pub const SUBTITLE_DURATION_MIN_SECONDS: u8 = 1;
pub const SUBTITLE_DURATION_MAX_SECONDS: u8 = 10;
pub const SUBTITLE_PADDING_MAX_PX: u32 = 64;
pub const SUBTITLE_BORDER_WIDTH_MAX_PX: u32 = 8;
pub const SUBTITLE_BORDER_RADIUS_MAX_PX: u32 = 48;
pub const SUBTITLE_TEXT_OUTLINE_MAX_PX: u32 = 6;
pub const DICTATION_BUBBLE_TEXT_OUTLINE_MAX_PX: u32 = 2;
pub const SUBTITLE_WIDTH_MAX_PX: u32 = 1_600;
pub const SUBTITLE_HEIGHT_MAX_PX: u32 = 1_200;
pub const LLM_MAX_ITERATIONS_MIN: u8 = 1;
pub const LLM_MAX_ITERATIONS_MAX: u8 = 30;
pub const OPENROUTER_DEFAULT_MODEL_ID: &str = "deepseek/deepseek-v4.1-flash-1214";

pub const fn default_true() -> bool {
    true
}

pub fn default_floating_overlay_font_size_px() -> u32 {
    24
}

pub fn default_floating_overlay_text_color() -> String {
    "#ffffff".to_string()
}

pub fn default_floating_overlay_background_color() -> String {
    "#000000".to_string()
}

pub fn default_floating_overlay_background_opacity() -> u8 {
    82
}

pub fn default_subtitle_duration_seconds() -> u8 {
    5
}

pub fn default_subtitle_padding_horizontal_px() -> u32 {
    18
}

pub fn default_subtitle_padding_vertical_px() -> u32 {
    14
}

pub fn default_subtitle_border_width_px() -> u32 {
    1
}

pub fn default_subtitle_border_color() -> String {
    "#ffffff".to_string()
}

pub fn default_subtitle_border_radius_px() -> u32 {
    8
}

pub fn default_subtitle_max_width_px() -> u32 {
    720
}

pub fn default_subtitle_min_height_px() -> u32 {
    58
}

pub fn default_subtitle_max_height_px() -> u32 {
    1_000
}

pub fn default_dictation_bubble_background_color() -> String {
    "#000000".to_string()
}

pub fn default_dictation_bubble_background_opacity() -> u8 {
    88
}

fn normalize_solid_background_color(value: &str) -> String {
    if value.trim() == "#ffffff" {
        "#ffffff".to_string()
    } else {
        "#000000".to_string()
    }
}

pub fn default_overlay_text_outline_color() -> String {
    "#000000".to_string()
}

fn normalize_hex_color(value: &str, fallback: fn() -> String) -> String {
    let value = value.trim();
    if value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        value.to_ascii_lowercase()
    } else {
        fallback()
    }
}

pub fn default_openrouter_model() -> String {
    OPENROUTER_DEFAULT_MODEL_ID.to_string()
}

pub fn default_translation_language() -> TranscriptionLanguage {
    TranscriptionLanguage::Ko
}

fn deserialize_translation_language<'de, D>(
    deserializer: D,
) -> Result<Option<TranscriptionLanguage>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Option::<TranscriptionLanguage>::deserialize(deserializer)
        .map(|language| language.filter(|value| *value != TranscriptionLanguage::Auto))
}

// An omitted patch preserves the preference; explicit null clears it.
fn deserialize_translation_language_patch<'de, D>(
    deserializer: D,
) -> Result<Option<Option<TranscriptionLanguage>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    deserialize_translation_language(deserializer).map(Some)
}

fn deserialize_present<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

pub fn default_transcription_language_hints() -> Vec<TranscriptionLanguage> {
    vec![TranscriptionLanguage::En, TranscriptionLanguage::Ko]
}

pub fn normalize_language_hints(hints: &[TranscriptionLanguage]) -> Vec<TranscriptionLanguage> {
    let mut normalized = Vec::new();
    for &language in hints {
        if language != TranscriptionLanguage::Auto && !normalized.contains(&language) {
            normalized.push(language);
        }
    }
    normalized
}

fn deserialize_language_hints<'de, D>(
    deserializer: D,
) -> Result<Vec<TranscriptionLanguage>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Vec::<TranscriptionLanguage>::deserialize(deserializer)
        .map(|hints| normalize_language_hints(&hints))
}
pub fn default_enhance_prompt_shortcut() -> String {
    "ctrl+alt+space".into()
}
pub fn default_mode_cycle_shortcut() -> String {
    "ctrl+alt+m".into()
}
fn default_output_mode() -> String {
    AS_SPOKEN_MODE.into()
}

pub fn default_llm_max_iterations() -> u8 {
    3
}

pub fn default_llm_summary_prompt_template() -> String {
    [
        "You are WakeNote's transcript summary assistant.",
        "Do not invent facts that are not present in the transcript. Mark uncertainty clearly.",
        "Write in the transcript's dominant language; if Korean is present, write in Korean.",
        "",
        "Date range: {{date_range}}",
        "Selected transcripts: {{selected_count}}",
        "",
        "Return this structure:",
        "- One-line summary",
        "- Key points",
        "- Decisions",
        "- Action items",
        "- Open questions",
        "",
        "Transcript:",
        "{{transcripts}}",
    ]
    .join("\n")
}

pub fn default_llm_report_prompt_template() -> String {
    [
        "You are WakeNote's detailed transcript report writer.",
        "Use only the supplied transcript as evidence. Do not add unsupported assumptions.",
        "Preserve important time/source context where it helps the reader verify the report.",
        "",
        "Date range: {{date_range}}",
        "Selected transcripts: {{selected_count}}",
        "",
        "Write a Markdown report with these sections:",
        "# Summary",
        "# Context",
        "# Chronological Details",
        "# Main Discussion Points",
        "# Decisions",
        "# Action Items",
        "# Risks and Issues",
        "# Open Questions",
        "# Evidence Notes",
        "",
        "Transcript:",
        "{{transcripts}}",
    ]
    .join("\n")
}

/// What an overlay box is made of. `Glass` takes only its tone from the
/// background color, and the opacity belongs to `Translucent`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OverlayBackgroundStyle {
    #[default]
    Translucent,
    Opaque,
    Glass,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FloatingOverlayCaptionStyle {
    pub font_size_px: u32,
    pub text_color: String,
    pub text_outline_width_px: u32,
    pub text_outline_color: String,
    pub background_style: OverlayBackgroundStyle,
    pub background_color: String,
    pub background_opacity: u8,
    pub animation: SubtitleAnimation,
    pub duration_seconds: u8,
    pub padding_horizontal_px: u32,
    pub padding_vertical_px: u32,
    pub border_width_px: u32,
    pub border_color: String,
    pub border_radius_px: u32,
    pub max_width_px: u32,
    pub min_height_px: u32,
    pub max_height_px: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DictationOverlayStyle {
    pub text_outline_width_px: u32,
    pub text_outline_color: String,
    pub background_style: OverlayBackgroundStyle,
    pub background_color: String,
    pub background_opacity: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "StoredTranscriptionOptions")]
pub struct TranscriptionOptions {
    pub streaming_enabled: bool,
    /// The model that takes over when the chosen one cannot transcribe. `None` is off.
    pub fallback_model_id: Option<String>,
}

impl Default for TranscriptionOptions {
    fn default() -> Self {
        Self {
            streaming_enabled: false,
            fallback_model_id: Some(TINY_ASR_MODEL_ID.to_string()),
        }
    }
}

#[derive(Deserialize)]
struct StoredTranscriptionOptions {
    #[serde(default)]
    streaming_enabled: bool,
    /// Absent and `null` differ: absent takes the default, `null` is off.
    #[serde(default, deserialize_with = "deserialize_present")]
    fallback_model_id: Option<Option<String>>,
    /// Older files name the fallback this way, for billing limits only. There, off
    /// was the default, so it does not say that the user wants none.
    #[serde(default)]
    cost_limit_fallback_enabled: bool,
    #[serde(default)]
    cost_limit_fallback_model_id: Option<String>,
}

impl From<StoredTranscriptionOptions> for TranscriptionOptions {
    fn from(stored: StoredTranscriptionOptions) -> Self {
        let fallback_model_id = stored.fallback_model_id.unwrap_or_else(|| {
            stored
                .cost_limit_fallback_model_id
                .filter(|_| stored.cost_limit_fallback_enabled)
                .or(Self::default().fallback_model_id)
        });
        Self {
            streaming_enabled: stored.streaming_enabled,
            fallback_model_id,
        }
    }
}

impl Default for DictationOverlayStyle {
    fn default() -> Self {
        AppSettings::default().dictation_overlay_style()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Light,
    Dark,
    /// Follow the macOS appearance.
    System,
}

/// The language of the menus and messages, not of what people say.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppLanguage {
    /// Follow the language of macOS.
    #[default]
    System,
    En,
    Ko,
}

/// How much room the lists and pages of the main window give each row.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InterfaceDensity {
    #[default]
    Comfortable,
    Compact,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrayClickAction {
    TogglePause,
    OpenMenu,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TranscriptionLanguage {
    Auto,
    #[default]
    Ko,
    En,
    Ja,
    Zh,
    Es,
    Vi,
    Fr,
    De,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DictationCueSound {
    Original,
    #[default]
    Alternative,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DictationCueVolume {
    Muted,
    Small,
    #[default]
    Medium,
    Large,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DictationBubblePosition {
    TopLeft,
    #[default]
    TopCenter,
    TopRight,
    BottomLeft,
    BottomCenter,
    BottomRight,
}

impl TranscriptionLanguage {
    pub fn whisper_code(self) -> Option<&'static str> {
        match self {
            Self::Auto => None,
            Self::Ko => Some("ko"),
            Self::En => Some("en"),
            Self::Ja => Some("ja"),
            Self::Zh => Some("zh"),
            Self::Es => Some("es"),
            Self::Vi => Some("vi"),
            Self::Fr => Some("fr"),
            Self::De => Some("de"),
        }
    }
}

/// One entry in the microphone priority list. Persisted alongside the legacy
/// `selected_microphone[_label]` fields so the UI can render an unplugged
/// device's name even when it isn't currently enumerable from cpal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MicrophonePriorityEntry {
    pub id: String,
    pub label: String,
}

pub const MAX_CAPTURE_MICROPHONES: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MicrophoneSlot {
    Primary,
    Secondary,
}

impl MicrophoneSlot {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Primary => "primary",
            Self::Secondary => "secondary",
        }
    }

    pub const fn from_index(index: usize) -> Option<Self> {
        match index {
            0 => Some(Self::Primary),
            1 => Some(Self::Secondary),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CaptureMicrophoneEntry {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub core_audio_uid: Option<String>,
}

/// Per-source override for "auto-prompt on detection". Only recognized source
/// ids (see [`crate::sources`]) are kept; entries with an unknown id are dropped
/// during [`AppSettings::apply_patch`]. Sources without an entry fall back to the
/// source's `default_auto_prompt`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceAutoPromptEntry {
    pub source_id: String,
    pub auto_prompt: bool,
}

/// User-defined system-audio source. WakeNote matches the active window title
/// or owning app name against `title_patterns` and captures the owning app
/// process when matched.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CustomSourceEntry {
    pub id: String,
    pub label: String,
    pub title_patterns: Vec<String>,
    pub auto_prompt: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DictionaryEntry {
    pub id: String,
    pub term: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WebhookPayloadFormat {
    #[default]
    TextOnly,
    Json,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct LiveTranscriptionWebhookSettings {
    pub enabled: bool,
    pub endpoint_url: String,
    pub payload_format: WebhookPayloadFormat,
    pub auto_delete_history: bool,
}

impl Default for LiveTranscriptionWebhookSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            endpoint_url: String::new(),
            payload_format: WebhookPayloadFormat::TextOnly,
            auto_delete_history: true,
        }
    }
}

impl std::fmt::Debug for LiveTranscriptionWebhookSettings {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LiveTranscriptionWebhookSettings")
            .field("enabled", &self.enabled)
            .field("endpoint_url", &"<redacted>")
            .field("payload_format", &self.payload_format)
            .field("auto_delete_history", &self.auto_delete_history)
            .finish()
    }
}

impl LiveTranscriptionWebhookSettings {
    pub fn validate(&self) -> Result<(), String> {
        if !self.enabled {
            return Ok(());
        }
        let raw = self.endpoint_url.trim();
        let url = reqwest::Url::parse(raw).ok();
        let http_scheme = raw
            .get(..7)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("http://"))
            || raw
                .get(..8)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("https://"));
        if !http_scheme
            || raw.chars().any(char::is_whitespace)
            || !url.is_some_and(|url| {
                matches!(url.scheme(), "http" | "https") && url.host_str().is_some()
            })
        {
            return Err("Enter a valid http:// or https:// webhook URL.".into());
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AppSettings {
    #[serde(default)]
    pub live_transcription_webhook: LiveTranscriptionWebhookSettings,
    pub recording_enabled: bool,
    pub transcription_enabled: bool,
    pub transcription_language: TranscriptionLanguage,
    #[serde(
        default = "default_transcription_language_hints",
        deserialize_with = "deserialize_language_hints"
    )]
    pub transcription_language_hints: Vec<TranscriptionLanguage>,
    pub suppress_low_confidence_transcripts: bool,
    pub pause_all: bool,
    pub selected_microphone: String,
    pub selected_microphone_label: String,
    /// Ordered list of preferred microphones. Position 0 is the top-priority
    /// device that capture tries first and that the watchdog re-attempts
    /// every [`TOP_PRIORITY_RECHECK`](crate::audio::TOP_PRIORITY_RECHECK)
    /// when the active device is somewhere further down the list.
    #[serde(default)]
    pub microphone_priority: Vec<MicrophonePriorityEntry>,
    #[serde(default)]
    pub capture_microphones: Vec<CaptureMicrophoneEntry>,
    #[serde(default = "default_merge_microphone_inputs")]
    pub merge_microphone_inputs: bool,
    #[serde(default)]
    pub priority_microphone_inputs: bool,
    pub save_root: String,
    pub save_root_confirmed: bool,
    /// Append detailed error and event lines to `<save root>/logs/YYYY/MM/YYMMDD.log`.
    #[serde(default)]
    pub diagnostic_logging_enabled: bool,
    pub audio_format: AudioFormat,
    #[serde(default = "default_audio_bitrate_kbps")]
    pub audio_bitrate_kbps: u32,
    /// Delete a WakeNote recording's audio once its transcript is saved.
    #[serde(default)]
    pub discard_transcript_audio: bool,
    pub threshold_dbfs: f32,
    pub calibration_completed: bool,
    pub attack_ms: u64,
    pub release_ms: u64,
    pub pre_roll_ms: u64,
    #[serde(default = "default_lead_in_padding_ms")]
    pub lead_in_padding_ms: u64,
    pub post_roll_ms: u64,
    pub min_chunk_ms: u64,
    pub max_chunk_ms: u64,
    pub selected_model: String,
    /// Default model for saved meeting transcription. Empty follows
    /// `selected_model`.
    #[serde(default)]
    pub meeting_model: String,
    #[serde(default)]
    pub transcription_options: TranscriptionOptions,
    pub model_directory: String,
    #[serde(default = "default_true")]
    pub dictionary_enabled: bool,
    #[serde(default)]
    pub dictionary: Vec<DictionaryEntry>,
    pub vad_enabled: bool,
    #[serde(default = "default_true")]
    pub voice_auto_level_enabled: bool,
    pub launch_at_login: bool,
    pub start_live_input_on_launch: bool,
    /// The welcome tour was finished or skipped.
    #[serde(default = "default_true")]
    pub permission_onboarding_seen: bool,
    #[serde(default)]
    pub input_monitoring_enabled: bool,
    #[serde(default)]
    pub auto_transcript_input_enabled: bool,
    #[serde(default)]
    pub auto_transcript_input_trailing_space: bool,
    #[serde(default)]
    pub auto_transcript_input_model: String,
    /// Type only finished Capture transcripts. Capture then keeps its normal
    /// chunking and transcription model instead of the streaming auto-type ones.
    #[serde(default)]
    pub auto_transcript_input_final_only: bool,
    #[serde(default)]
    pub text_transform_provider: ChatProvider,
    #[serde(default)]
    pub summary_provider: ChatProvider,
    #[serde(default)]
    pub detailed_report_provider: ChatProvider,
    #[serde(default)]
    pub text_transform_model: String,
    #[serde(default)]
    pub subtitle_translation_enabled: bool,
    #[serde(default = "default_translation_language")]
    pub subtitle_translation_language: TranscriptionLanguage,
    #[serde(default)]
    pub transcription_translation_enabled: bool,
    #[serde(default, deserialize_with = "deserialize_translation_language")]
    pub transcription_translation_language: Option<TranscriptionLanguage>,
    #[serde(default)]
    pub dictation_translation_enabled: bool,
    #[serde(default = "default_translation_language")]
    pub dictation_translation_language: TranscriptionLanguage,
    /// Id of the output mode for dictation. The menu bar and shortcuts change it
    /// alone, so it stays apart from the definitions below.
    #[serde(default = "default_output_mode")]
    pub dictation_mode: String,
    /// Id of the output mode that edits finished transcripts.
    #[serde(default = "default_output_mode")]
    pub transcription_mode: String,
    /// Edited prompts of built-in modes by id; one without an edit uses its default.
    #[serde(default)]
    pub mode_prompts: BTreeMap<String, String>,
    #[serde(default)]
    pub custom_modes: Vec<OutputMode>,
    /// Mode ids as the user arranged them. Empty keeps the built-in modes first.
    #[serde(default)]
    pub mode_order: Vec<String>,
    /// Global shortcuts that select a mode, by mode id.
    #[serde(default)]
    pub mode_shortcuts: BTreeMap<String, String>,
    /// Global shortcut that selects the next mode. Empty turns it off.
    #[serde(default = "default_mode_cycle_shortcut")]
    pub mode_cycle_shortcut: String,
    #[serde(default)]
    pub dictation_natural_wording: bool,
    #[serde(default)]
    pub enhance_prompt_enabled: bool,
    #[serde(default = "default_enhance_prompt_shortcut")]
    pub enhance_prompt_shortcut: String,
    /// Per-capture mode only; never persisted as a preference.
    #[serde(skip)]
    pub dictation_enhance_prompt: bool,
    /// Enable the hold and optional toggle dictation hotkeys. Off by default.
    #[serde(default)]
    pub dictation_enabled: bool,
    #[serde(default = "default_dictation_shortcut")]
    pub dictation_shortcut: String,
    /// Empty until configured, so existing hotkeys keep their behavior.
    #[serde(default)]
    pub dictation_toggle_shortcut: String,
    #[serde(default = "default_dictation_language")]
    pub dictation_language: TranscriptionLanguage,
    #[serde(default)]
    pub dictation_start_sound: DictationCueSound,
    #[serde(default)]
    pub dictation_stop_sound: DictationCueSound,
    #[serde(default)]
    pub dictation_end_sound: DictationCueSound,
    #[serde(default)]
    pub dictation_cue_volume: DictationCueVolume,
    #[serde(default)]
    pub dictation_bubble_position: DictationBubblePosition,
    #[serde(default = "default_dictation_bubble_background_color")]
    pub dictation_bubble_background_color: String,
    #[serde(default = "default_dictation_bubble_background_opacity")]
    pub dictation_bubble_background_opacity: u8,
    #[serde(default)]
    pub dictation_bubble_background_style: OverlayBackgroundStyle,
    #[serde(default)]
    pub dictation_bubble_text_outline_width_px: u32,
    #[serde(default = "default_overlay_text_outline_color")]
    pub dictation_bubble_text_outline_color: String,
    #[serde(default)]
    pub dictation_model: String,
    #[serde(default = "default_dictation_copy_to_clipboard")]
    pub dictation_copy_to_clipboard: bool,
    #[serde(default)]
    pub dictation_remove_trailing_space: bool,
    pub show_dock_icon: bool,
    pub show_tray_icon: bool,
    #[serde(default = "default_tray_left_click_action")]
    pub tray_left_click_action: TrayClickAction,
    /// Show the live input level beside the menu bar icon while input runs.
    #[serde(default)]
    pub show_menu_bar_level: bool,
    /// Follow the menu bar input level with " dB".
    #[serde(default = "default_true")]
    pub show_menu_bar_level_unit: bool,
    /// While the level shows, hide the status dot and draw the level in the
    /// dot's color instead.
    #[serde(default)]
    pub menu_bar_level_colored: bool,
    pub show_floating_overlay: bool,
    #[serde(default)]
    pub subtitle_source_mode: SubtitleSourceMode,
    pub floating_overlay_position: FloatingOverlayPosition,
    #[serde(default = "default_floating_overlay_font_size_px")]
    pub floating_overlay_font_size_px: u32,
    #[serde(default = "default_floating_overlay_text_color")]
    pub floating_overlay_text_color: String,
    #[serde(default = "default_floating_overlay_background_color")]
    pub floating_overlay_background_color: String,
    #[serde(default = "default_floating_overlay_background_opacity")]
    pub floating_overlay_background_opacity: u8,
    #[serde(default)]
    pub subtitle_background_style: OverlayBackgroundStyle,
    #[serde(default)]
    pub subtitle_text_outline_width_px: u32,
    #[serde(default = "default_overlay_text_outline_color")]
    pub subtitle_text_outline_color: String,
    #[serde(default = "default_subtitle_duration_seconds")]
    pub subtitle_duration_seconds: u8,
    #[serde(default)]
    pub subtitle_animation: SubtitleAnimation,
    #[serde(default = "default_subtitle_padding_horizontal_px")]
    pub subtitle_padding_horizontal_px: u32,
    #[serde(default = "default_subtitle_padding_vertical_px")]
    pub subtitle_padding_vertical_px: u32,
    #[serde(default = "default_subtitle_border_width_px")]
    pub subtitle_border_width_px: u32,
    #[serde(default = "default_subtitle_border_color")]
    pub subtitle_border_color: String,
    #[serde(default = "default_subtitle_border_radius_px")]
    pub subtitle_border_radius_px: u32,
    #[serde(default = "default_subtitle_max_width_px")]
    pub subtitle_max_width_px: u32,
    #[serde(default = "default_subtitle_min_height_px")]
    pub subtitle_min_height_px: u32,
    #[serde(default = "default_subtitle_max_height_px")]
    pub subtitle_max_height_px: u32,
    pub theme_mode: ThemeMode,
    pub theme_primary_color: String,
    /// Size of everything in the main window, in percent.
    #[serde(default = "default_interface_zoom")]
    pub interface_zoom: u16,
    #[serde(default)]
    pub interface_density: InterfaceDensity,
    #[serde(default)]
    pub app_language: AppLanguage,
    /// Master switch for system-audio (Google Meet / YouTube …) capture.
    #[serde(default)]
    pub system_audio_enabled: bool,
    /// When on, the Transcripts player auto-advances to the next item on end.
    #[serde(default)]
    pub autoplay_next_transcript: bool,
    /// OpenRouter model used for transcript summary/report generation.
    #[serde(default = "default_openrouter_model")]
    pub openrouter_model: String,
    /// Prompt template for concise transcript summaries.
    #[serde(default = "default_llm_summary_prompt_template")]
    pub llm_summary_prompt_template: String,
    /// Prompt template for detailed transcript reports.
    #[serde(default = "default_llm_report_prompt_template")]
    pub llm_report_prompt_template: String,
    /// Maximum refinement iterations for LLM-generated output.
    #[serde(default = "default_llm_max_iterations")]
    pub llm_max_iterations: u8,
    /// Per-source "auto-prompt on detection" overrides; see [`resolve_auto_prompt`].
    #[serde(default)]
    pub source_auto_prompt: Vec<SourceAutoPromptEntry>,
    /// User-defined system-audio sources matched by window title or app name.
    #[serde(default)]
    pub custom_sources: Vec<CustomSourceEntry>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SettingsPatch {
    pub live_transcription_webhook: Option<LiveTranscriptionWebhookSettings>,
    pub recording_enabled: Option<bool>,
    pub transcription_enabled: Option<bool>,
    pub transcription_language: Option<TranscriptionLanguage>,
    pub transcription_language_hints: Option<Vec<TranscriptionLanguage>>,
    pub suppress_low_confidence_transcripts: Option<bool>,
    pub pause_all: Option<bool>,
    pub selected_microphone: Option<String>,
    pub selected_microphone_label: Option<String>,
    pub microphone_priority: Option<Vec<MicrophonePriorityEntry>>,
    pub capture_microphones: Option<Vec<CaptureMicrophoneEntry>>,
    pub merge_microphone_inputs: Option<bool>,
    pub priority_microphone_inputs: Option<bool>,
    pub save_root: Option<String>,
    pub diagnostic_logging_enabled: Option<bool>,
    pub audio_format: Option<AudioFormat>,
    pub audio_bitrate_kbps: Option<u32>,
    pub discard_transcript_audio: Option<bool>,
    pub threshold_dbfs: Option<f32>,
    pub calibration_completed: Option<bool>,
    pub attack_ms: Option<u64>,
    pub release_ms: Option<u64>,
    pub pre_roll_ms: Option<u64>,
    pub lead_in_padding_ms: Option<u64>,
    pub post_roll_ms: Option<u64>,
    pub min_chunk_ms: Option<u64>,
    pub max_chunk_ms: Option<u64>,
    pub selected_model: Option<String>,
    pub meeting_model: Option<String>,
    pub transcription_options: Option<TranscriptionOptions>,
    pub model_directory: Option<String>,
    pub dictionary_enabled: Option<bool>,
    pub dictionary: Option<Vec<DictionaryEntry>>,
    pub vad_enabled: Option<bool>,
    pub voice_auto_level_enabled: Option<bool>,
    pub launch_at_login: Option<bool>,
    pub start_live_input_on_launch: Option<bool>,
    pub permission_onboarding_seen: Option<bool>,
    pub input_monitoring_enabled: Option<bool>,
    pub auto_transcript_input_enabled: Option<bool>,
    pub auto_transcript_input_trailing_space: Option<bool>,
    pub auto_transcript_input_model: Option<String>,
    pub auto_transcript_input_final_only: Option<bool>,
    pub text_transform_provider: Option<ChatProvider>,
    pub summary_provider: Option<ChatProvider>,
    pub detailed_report_provider: Option<ChatProvider>,
    pub text_transform_model: Option<String>,
    pub subtitle_translation_enabled: Option<bool>,
    pub subtitle_translation_language: Option<TranscriptionLanguage>,
    pub transcription_translation_enabled: Option<bool>,
    #[serde(
        default,
        deserialize_with = "deserialize_translation_language_patch",
        skip_serializing_if = "Option::is_none"
    )]
    pub transcription_translation_language: Option<Option<TranscriptionLanguage>>,
    pub dictation_translation_enabled: Option<bool>,
    pub dictation_translation_language: Option<TranscriptionLanguage>,
    pub dictation_mode: Option<String>,
    pub transcription_mode: Option<String>,
    pub mode_prompts: Option<BTreeMap<String, String>>,
    pub custom_modes: Option<Vec<OutputMode>>,
    pub mode_order: Option<Vec<String>>,
    pub mode_shortcuts: Option<BTreeMap<String, String>>,
    pub mode_cycle_shortcut: Option<String>,
    pub dictation_natural_wording: Option<bool>,
    pub enhance_prompt_enabled: Option<bool>,
    pub enhance_prompt_shortcut: Option<String>,
    pub dictation_enabled: Option<bool>,
    pub dictation_shortcut: Option<String>,
    pub dictation_toggle_shortcut: Option<String>,
    pub dictation_language: Option<TranscriptionLanguage>,
    pub dictation_start_sound: Option<DictationCueSound>,
    pub dictation_stop_sound: Option<DictationCueSound>,
    pub dictation_end_sound: Option<DictationCueSound>,
    pub dictation_cue_volume: Option<DictationCueVolume>,
    pub dictation_bubble_position: Option<DictationBubblePosition>,
    pub dictation_bubble_background_color: Option<String>,
    pub dictation_bubble_background_opacity: Option<u8>,
    pub dictation_bubble_background_style: Option<OverlayBackgroundStyle>,
    pub dictation_bubble_text_outline_width_px: Option<u32>,
    pub dictation_bubble_text_outline_color: Option<String>,
    pub dictation_model: Option<String>,
    pub dictation_copy_to_clipboard: Option<bool>,
    pub dictation_remove_trailing_space: Option<bool>,
    pub show_dock_icon: Option<bool>,
    pub show_tray_icon: Option<bool>,
    pub tray_left_click_action: Option<TrayClickAction>,
    pub show_menu_bar_level: Option<bool>,
    pub show_menu_bar_level_unit: Option<bool>,
    pub menu_bar_level_colored: Option<bool>,
    pub show_floating_overlay: Option<bool>,
    pub subtitle_source_mode: Option<SubtitleSourceMode>,
    pub floating_overlay_position: Option<FloatingOverlayPosition>,
    pub floating_overlay_font_size_px: Option<u32>,
    pub floating_overlay_text_color: Option<String>,
    pub floating_overlay_background_color: Option<String>,
    pub floating_overlay_background_opacity: Option<u8>,
    pub subtitle_background_style: Option<OverlayBackgroundStyle>,
    pub subtitle_text_outline_width_px: Option<u32>,
    pub subtitle_text_outline_color: Option<String>,
    pub subtitle_duration_seconds: Option<u8>,
    pub subtitle_animation: Option<SubtitleAnimation>,
    pub subtitle_padding_horizontal_px: Option<u32>,
    pub subtitle_padding_vertical_px: Option<u32>,
    pub subtitle_border_width_px: Option<u32>,
    pub subtitle_border_color: Option<String>,
    pub subtitle_border_radius_px: Option<u32>,
    pub subtitle_max_width_px: Option<u32>,
    pub subtitle_min_height_px: Option<u32>,
    pub subtitle_max_height_px: Option<u32>,
    pub theme_mode: Option<ThemeMode>,
    pub theme_primary_color: Option<String>,
    pub interface_zoom: Option<u16>,
    pub interface_density: Option<InterfaceDensity>,
    pub app_language: Option<AppLanguage>,
    pub system_audio_enabled: Option<bool>,
    pub autoplay_next_transcript: Option<bool>,
    pub openrouter_model: Option<String>,
    pub llm_summary_prompt_template: Option<String>,
    pub llm_report_prompt_template: Option<String>,
    pub llm_max_iterations: Option<u8>,
    pub source_auto_prompt: Option<Vec<SourceAutoPromptEntry>>,
    pub custom_sources: Option<Vec<CustomSourceEntry>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LaunchAtLoginAction {
    Enable,
    Disable,
    Unchanged,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LiveCaptureRuntimeAction {
    Start,
    Stop,
    Restart,
    Reconcile,
    Unchanged,
}

pub fn default_microphone_priority() -> Vec<MicrophonePriorityEntry> {
    vec![MicrophonePriorityEntry {
        id: "default".to_string(),
        label: "System Default".to_string(),
    }]
}

pub fn default_capture_microphones() -> Vec<CaptureMicrophoneEntry> {
    vec![CaptureMicrophoneEntry {
        id: "default".to_string(),
        label: "System Default".to_string(),
        core_audio_uid: None,
    }]
}

pub const fn default_merge_microphone_inputs() -> bool {
    true
}

pub fn default_dictation_shortcut() -> String {
    "ctrl+shift".to_string()
}

pub const fn default_dictation_language() -> TranscriptionLanguage {
    TranscriptionLanguage::Auto
}

pub const fn default_dictation_copy_to_clipboard() -> bool {
    true
}

/// Two configured inputs are the same physical microphone when their ids match
/// or they share a non-empty Core Audio UID. Both slots may name that device.
pub fn same_physical_input(
    left_id: &str,
    left_uid: Option<&str>,
    right_id: &str,
    right_uid: Option<&str>,
) -> bool {
    let same_id = !left_id.is_empty() && left_id == right_id;
    let same_uid = matches!((left_uid, right_uid), (Some(left), Some(right)) if !left.is_empty() && left == right);
    same_id || same_uid
}

pub fn same_physical_microphone(
    left: &CaptureMicrophoneEntry,
    right: &CaptureMicrophoneEntry,
) -> bool {
    same_physical_input(
        &left.id,
        left.core_audio_uid.as_deref(),
        &right.id,
        right.core_audio_uid.as_deref(),
    )
}

/// Both configured slots name one physical microphone.
pub fn capture_microphones_share_device(entries: &[CaptureMicrophoneEntry]) -> bool {
    match entries {
        [left, right, ..] => same_physical_microphone(left, right),
        _ => false,
    }
}

/// Live transcript identity for one slot.
/// Distinct devices stay `microphone:{device_id}`. Shared devices include the
/// slot so the two streams do not suppress each other.
pub fn microphone_source_key(
    device_id: &str,
    slot: MicrophoneSlot,
    capture_microphones: &[CaptureMicrophoneEntry],
) -> String {
    if device_id.is_empty() {
        return "microphone".to_string();
    }
    if capture_microphones_share_device(capture_microphones) {
        format!("microphone:{}:{device_id}", slot.as_str())
    } else {
        format!("microphone:{device_id}")
    }
}

pub fn normalize_capture_microphones(
    entries: Vec<CaptureMicrophoneEntry>,
) -> Vec<CaptureMicrophoneEntry> {
    let normalized = entries
        .into_iter()
        .filter_map(|entry| {
            let id = entry.id.trim().to_string();
            // The same physical microphone may occupy both slots. Empty ids are
            // still dropped, and the list is still capped at two slots.
            if id.is_empty() {
                return None;
            }
            let label = if entry.label.trim().is_empty() {
                if id == "default" {
                    "System Default".to_string()
                } else {
                    id.clone()
                }
            } else {
                entry.label.trim().to_string()
            };
            let core_audio_uid = entry
                .core_audio_uid
                .map(|uid| uid.trim().to_string())
                .filter(|uid| !uid.is_empty());
            Some(CaptureMicrophoneEntry {
                id,
                label,
                core_audio_uid,
            })
        })
        .take(MAX_CAPTURE_MICROPHONES)
        .collect::<Vec<_>>();

    if normalized.is_empty() {
        return default_capture_microphones();
    }
    normalized
}

pub fn default_audio_bitrate_kbps() -> u32 {
    96
}

pub fn default_lead_in_padding_ms() -> u64 {
    200
}

pub fn default_tray_left_click_action() -> TrayClickAction {
    TrayClickAction::OpenMenu
}

/// Percentages the main window can be shown at. The menu and its shortcuts move
/// by `INTERFACE_ZOOM_STEP`.
pub const INTERFACE_ZOOM_MIN: u16 = 50;
pub const INTERFACE_ZOOM_MAX: u16 = 300;
const INTERFACE_ZOOM_STEP: u16 = 10;

pub fn default_interface_zoom() -> u16 {
    100
}

/// The next size up or down from what a window with room for `widest` percent
/// shows. A size that would not fit is never reached.
pub fn stepped_interface_zoom(current: u16, widest: u16, larger: bool) -> u16 {
    let shown = current.min(widest);
    if larger {
        let next = (shown / INTERFACE_ZOOM_STEP + 1) * INTERFACE_ZOOM_STEP;
        if next <= widest { next } else { current }
    } else {
        (shown.saturating_sub(1) / INTERFACE_ZOOM_STEP * INTERFACE_ZOOM_STEP)
            .max(INTERFACE_ZOOM_MIN)
    }
}

pub fn clamp_audio_bitrate_kbps(value: u32) -> u32 {
    match value {
        0..=80 => 64,
        81..=112 => 96,
        _ => 128,
    }
}

pub fn clamp_llm_max_iterations(value: u8) -> u8 {
    value.clamp(LLM_MAX_ITERATIONS_MIN, LLM_MAX_ITERATIONS_MAX)
}

pub fn launch_at_login_action_for_patch(
    settings: &AppSettings,
    patch: &SettingsPatch,
) -> LaunchAtLoginAction {
    match patch.launch_at_login {
        Some(true) if !settings.launch_at_login => LaunchAtLoginAction::Enable,
        Some(false) if settings.launch_at_login => LaunchAtLoginAction::Disable,
        _ => LaunchAtLoginAction::Unchanged,
    }
}

pub fn live_capture_runtime_action_for_patch(
    settings: &AppSettings,
    patch: &SettingsPatch,
) -> LiveCaptureRuntimeAction {
    let currently_running = live_capture_should_run(settings);
    let next_recording_enabled = patch
        .recording_enabled
        .unwrap_or(settings.recording_enabled);
    let next_pause_all = patch.pause_all.unwrap_or(settings.pause_all);
    let should_run = next_recording_enabled && !next_pause_all;
    let capture_microphones_changed = patch.capture_microphones.as_ref().is_some_and(|entries| {
        normalize_capture_microphones(entries.clone()) != settings.capture_microphones
    });
    let microphone_processing_changed = {
        let mut next = settings.clone();
        next.apply_patch(patch.clone());
        next.microphone_processing() != settings.microphone_processing()
    };
    let microphone_changed = patch
        .selected_microphone
        .as_ref()
        .is_some_and(|value| value != &settings.selected_microphone)
        || patch
            .microphone_priority
            .as_ref()
            .is_some_and(|list| top_priority_id(list) != settings.selected_microphone);

    match (
        currently_running,
        should_run,
        microphone_changed,
        capture_microphones_changed,
        microphone_processing_changed,
    ) {
        (false, true, _, _, _) => LiveCaptureRuntimeAction::Start,
        (true, false, _, _, _) => LiveCaptureRuntimeAction::Stop,
        (true, true, _, _, true) => LiveCaptureRuntimeAction::Restart,
        (true, true, _, true, false) => LiveCaptureRuntimeAction::Reconcile,
        (true, true, true, false, false) => LiveCaptureRuntimeAction::Restart,
        _ => LiveCaptureRuntimeAction::Unchanged,
    }
}

/// Top-of-list device id for a priority list, or "default" when the list is
/// empty (which only happens transiently during user edits / migration).
pub fn top_priority_id(list: &[MicrophonePriorityEntry]) -> String {
    list.first()
        .map(|entry| entry.id.clone())
        .unwrap_or_else(|| "default".to_string())
}

pub fn top_priority_label(list: &[MicrophonePriorityEntry]) -> String {
    list.first()
        .map(|entry| entry.label.clone())
        .unwrap_or_else(|| "System Default".to_string())
}

pub fn live_capture_should_run(settings: &AppSettings) -> bool {
    settings.recording_enabled && !settings.pause_all
}

pub fn live_capture_should_start_on_launch(settings: &AppSettings) -> bool {
    settings.permission_onboarding_seen
        && settings.start_live_input_on_launch
        && live_capture_should_run(settings)
}

/// Whether detection should auto-prompt for a recognized source. A user override
/// in `source_auto_prompt` wins; otherwise the source's `default_auto_prompt`.
/// Unknown source ids return `false`.
pub fn resolve_auto_prompt(settings: &AppSettings, source_id: &str) -> bool {
    if let Some(entry) = settings
        .source_auto_prompt
        .iter()
        .find(|entry| entry.source_id == source_id)
    {
        return entry.auto_prompt;
    }
    crate::sources::recognized_source(source_id)
        .map(|source| source.default_auto_prompt)
        .or_else(|| {
            settings
                .custom_sources
                .iter()
                .find(|source| source.id == source_id)
                .map(|source| source.auto_prompt)
        })
        .unwrap_or(false)
}

fn source_id_is_known(settings: &AppSettings, source_id: &str) -> bool {
    crate::sources::recognized_source(source_id).is_some()
        || settings
            .custom_sources
            .iter()
            .any(|source| source.id == source_id)
}

pub fn expand_user_path(path: impl AsRef<str>) -> PathBuf {
    let path = path.as_ref();
    let Some(home) = crate::host::user_home_dir() else {
        return PathBuf::from(path);
    };

    if path == "~" {
        return PathBuf::from(home);
    }

    if let Some(rest) = path.strip_prefix("~/") {
        return PathBuf::from(home).join(rest);
    }

    PathBuf::from(path)
}

fn default_model_directory() -> String {
    #[cfg(windows)]
    {
        "~/AppData/Roaming/WakeNote/models".to_string()
    }
    #[cfg(not(windows))]
    {
        "~/Library/Application Support/WakeNote/models".to_string()
    }
}

fn clamp_threshold_dbfs(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(-90.0, -10.0)
    } else {
        AppSettings::default().threshold_dbfs
    }
}

fn clamp_ms(value: u64, min: u64, max: u64) -> u64 {
    value.clamp(min, max)
}

fn slugify_source_id(value: &str) -> String {
    let mut slug = String::new();
    let mut last_was_separator = false;
    for ch in value.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            last_was_separator = false;
        } else if (ch.is_ascii_whitespace() || ch == '-' || ch == '_') && !last_was_separator {
            slug.push('-');
            last_was_separator = true;
        }
    }
    slug.trim_matches('-').to_string()
}

fn normalize_source_id(
    requested_id: &str,
    label: &str,
    index: usize,
    used: &mut std::collections::HashSet<String>,
) -> String {
    let mut base = slugify_source_id(requested_id);
    if base.is_empty() {
        base = slugify_source_id(label);
    }
    if base.is_empty() {
        base = format!("source-{}", index + 1);
    }
    if crate::sources::recognized_source(&base).is_some() {
        base = format!("custom-{base}");
    }

    let mut candidate = base.clone();
    let mut suffix = 2;
    while used.contains(&candidate) || crate::sources::recognized_source(&candidate).is_some() {
        candidate = format!("{base}-{suffix}");
        suffix += 1;
    }
    used.insert(candidate.clone());
    candidate
}

fn normalize_custom_sources(list: Vec<CustomSourceEntry>) -> Vec<CustomSourceEntry> {
    let mut used_ids = std::collections::HashSet::new();
    list.into_iter()
        .enumerate()
        .filter_map(|(index, source)| {
            let label = source.label.trim().to_string();
            if label.is_empty() {
                return None;
            }

            let mut seen_patterns = std::collections::HashSet::new();
            let title_patterns = source
                .title_patterns
                .into_iter()
                .filter_map(|pattern| {
                    let trimmed = pattern.trim();
                    if trimmed.is_empty() {
                        return None;
                    }
                    let key = trimmed.to_lowercase();
                    if !seen_patterns.insert(key) {
                        return None;
                    }
                    Some(trimmed.to_string())
                })
                .collect::<Vec<_>>();
            if title_patterns.is_empty() {
                return None;
            }

            Some(CustomSourceEntry {
                id: normalize_source_id(&source.id, &label, index, &mut used_ids),
                label,
                title_patterns,
                auto_prompt: source.auto_prompt,
            })
        })
        .collect()
}

fn dictionary_comparison_key(value: &str) -> String {
    if value.is_ascii() {
        value.to_ascii_lowercase()
    } else {
        value.to_string()
    }
}

fn normalize_dictionary(list: Vec<DictionaryEntry>) -> Vec<DictionaryEntry> {
    let mut used_ids = std::collections::HashSet::new();
    list.into_iter()
        .enumerate()
        .filter_map(|(index, entry)| {
            let term = entry.term.trim().to_string();
            if term.is_empty() {
                return None;
            }

            let requested_id = entry.id.trim();
            let base_id = if requested_id.is_empty() {
                format!("dictionary-{}", index + 1)
            } else {
                requested_id.to_string()
            };
            let mut id = base_id.clone();
            let mut suffix = 2;
            while !used_ids.insert(id.clone()) {
                id = format!("{base_id}-{suffix}");
                suffix += 1;
            }

            let term_key = dictionary_comparison_key(&term);
            let mut seen_aliases = std::collections::HashSet::new();
            let aliases = entry
                .aliases
                .into_iter()
                .filter_map(|alias| {
                    let alias = alias.trim().to_string();
                    if alias.is_empty() {
                        return None;
                    }
                    let key = dictionary_comparison_key(&alias);
                    if key == term_key || !seen_aliases.insert(key) {
                        return None;
                    }
                    Some(alias)
                })
                .collect();

            Some(DictionaryEntry {
                id,
                term,
                aliases,
                enabled: entry.enabled,
            })
        })
        .collect()
}

impl AppSettings {
    /// How two microphones are recorded, as merged and prioritized, or nothing
    /// with one. A running capture keeps the processing it was started with.
    fn microphone_processing(&self) -> Option<(bool, bool)> {
        (self.capture_microphones.len() == 2).then_some((
            self.merge_microphone_inputs,
            self.priority_microphone_inputs,
        ))
    }

    pub fn normalize_capture_microphones(&mut self) {
        if self.capture_microphones.is_empty() {
            self.capture_microphones = vec![CaptureMicrophoneEntry {
                id: if self.selected_microphone.is_empty() {
                    "default".to_string()
                } else {
                    self.selected_microphone.clone()
                },
                label: if self.selected_microphone_label.is_empty() {
                    if self.selected_microphone == "default" {
                        "System Default".to_string()
                    } else {
                        self.selected_microphone.clone()
                    }
                } else {
                    self.selected_microphone_label.clone()
                },
                core_audio_uid: None,
            }];
        }
        self.capture_microphones =
            normalize_capture_microphones(std::mem::take(&mut self.capture_microphones));
        let primary = self
            .capture_microphones
            .first()
            .cloned()
            .expect("capture microphones are non-empty after normalization");
        self.selected_microphone = primary.id.clone();
        self.selected_microphone_label = primary.label.clone();

        if let Some(existing) = self.microphone_priority.first_mut() {
            existing.id = primary.id;
            existing.label = primary.label;
        } else {
            self.microphone_priority.push(MicrophonePriorityEntry {
                id: primary.id,
                label: primary.label,
            });
        }
    }

    /// Reconcile [`Self::microphone_priority`] with the legacy
    /// `selected_microphone[_label]` fields. The priority list is the source of
    /// truth: after this call, `priority[0]` and the legacy single-mic fields
    /// always match. Older persisted settings without a priority list (or with
    /// a list that no longer matches the legacy fields, e.g. after a migration
    /// from a release that only wrote the single field) get repaired here.
    pub fn normalize_microphone_priority(&mut self) {
        // Drop any empty / duplicate entries from the priority list first.
        let mut seen = std::collections::HashSet::new();
        self.microphone_priority
            .retain(|entry| !entry.id.is_empty() && seen.insert(entry.id.clone()));

        if self.microphone_priority.is_empty() {
            // Legacy / fresh install: build a single-entry list from the
            // selected-microphone fields.
            let id = if self.selected_microphone.is_empty() {
                "default".to_string()
            } else {
                self.selected_microphone.clone()
            };
            let label = if self.selected_microphone_label.is_empty() {
                if id == "default" {
                    "System Default".to_string()
                } else {
                    id.clone()
                }
            } else {
                self.selected_microphone_label.clone()
            };
            self.microphone_priority
                .push(MicrophonePriorityEntry { id, label });
        }

        let top = self
            .microphone_priority
            .first()
            .cloned()
            .expect("priority list is non-empty after repair");
        self.selected_microphone = top.id;
        self.selected_microphone_label = top.label;
    }

    pub fn apply_patch(&mut self, patch: SettingsPatch) {
        let chooses_cycle_shortcut = patch.mode_cycle_shortcut.is_some();
        if let Some(value) = patch.text_transform_provider {
            self.text_transform_provider = value;
        }
        if let Some(value) = patch.summary_provider {
            self.summary_provider = value;
        }
        if let Some(value) = patch.detailed_report_provider {
            self.detailed_report_provider = value;
        }
        if let Some(value) = patch.text_transform_model.as_ref() {
            self.text_transform_model = value.trim().to_string();
        }
        if let Some(value) = patch.subtitle_translation_enabled.as_ref() {
            self.subtitle_translation_enabled = *value;
        }
        if let Some(value) = patch.subtitle_translation_language.as_ref() {
            self.subtitle_translation_language = if *value == TranscriptionLanguage::Auto {
                default_translation_language()
            } else {
                *value
            };
        }
        if let Some(value) = patch.transcription_translation_enabled.as_ref() {
            self.transcription_translation_enabled = *value;
        }
        if let Some(value) = patch.transcription_translation_language.as_ref() {
            self.transcription_translation_language =
                value.filter(|language| *language != TranscriptionLanguage::Auto);
        }
        if self.transcription_translation_language.is_none() {
            self.transcription_translation_enabled = false;
        }
        if let Some(value) = patch.dictation_translation_enabled.as_ref() {
            self.dictation_translation_enabled = *value;
        }
        if let Some(value) = patch.dictation_translation_language.as_ref() {
            self.dictation_translation_language = if *value == TranscriptionLanguage::Auto {
                default_translation_language()
            } else {
                *value
            };
        }
        if let Some(value) = patch.dictation_mode {
            self.dictation_mode = value;
        }
        if let Some(value) = patch.transcription_mode {
            self.transcription_mode = value;
        }
        if let Some(value) = patch.mode_prompts {
            self.mode_prompts = value;
        }
        if let Some(value) = patch.custom_modes {
            self.custom_modes = value;
        }
        if let Some(value) = patch.mode_order {
            self.mode_order = value;
        }
        if let Some(value) = patch.mode_shortcuts {
            self.mode_shortcuts = value;
        }
        if let Some(value) = patch.mode_cycle_shortcut {
            self.mode_cycle_shortcut = value.trim().to_lowercase();
        }
        self.normalize_output_modes();
        if let Some(value) = patch.dictation_natural_wording {
            self.dictation_natural_wording = value;
        }
        if let Some(value) = patch.enhance_prompt_enabled.as_ref() {
            self.enhance_prompt_enabled = *value;
        }
        if let Some(value) = patch.enhance_prompt_shortcut.as_ref() {
            self.enhance_prompt_shortcut = value.trim().to_lowercase();
        }
        let capture_microphones_patch = patch.capture_microphones.clone();
        let legacy_microphone_patch = patch.selected_microphone.is_some()
            || patch.selected_microphone_label.is_some()
            || patch.microphone_priority.is_some();
        if let Some(value) = patch.recording_enabled {
            self.recording_enabled = value;
        }
        if let Some(value) = patch.transcription_enabled {
            self.transcription_enabled = value;
        }
        if let Some(value) = patch.transcription_language {
            self.transcription_language = value;
        }
        if let Some(value) = patch.transcription_language_hints {
            self.transcription_language_hints = normalize_language_hints(&value);
        }
        if let Some(value) = patch.suppress_low_confidence_transcripts {
            self.suppress_low_confidence_transcripts = value;
        }
        if let Some(value) = patch.pause_all {
            self.pause_all = value;
        }
        // Legacy single-mic fields. If the patch carries only these (no
        // explicit microphone_priority), splice the new value into position 0
        // of the priority list so the priority stays in sync.
        let legacy_mic_changed =
            patch.selected_microphone.is_some() || patch.selected_microphone_label.is_some();
        if let Some(value) = patch.selected_microphone {
            self.selected_microphone = value;
        }
        if let Some(value) = patch.selected_microphone_label {
            self.selected_microphone_label = value;
        }
        if legacy_mic_changed && patch.microphone_priority.is_none() {
            // Move/insert the legacy selection to the top of the priority list.
            let new_top = MicrophonePriorityEntry {
                id: self.selected_microphone.clone(),
                label: self.selected_microphone_label.clone(),
            };
            self.microphone_priority
                .retain(|entry| entry.id != new_top.id);
            self.microphone_priority.insert(0, new_top);
        }
        if let Some(list) = patch.microphone_priority {
            self.microphone_priority = list;
        }
        self.normalize_microphone_priority();
        if let Some(list) = capture_microphones_patch {
            self.capture_microphones = list;
        } else if legacy_microphone_patch {
            self.capture_microphones = vec![CaptureMicrophoneEntry {
                id: self.selected_microphone.clone(),
                label: self.selected_microphone_label.clone(),
                core_audio_uid: None,
            }];
        }
        self.normalize_capture_microphones();
        if let Some(value) = patch.merge_microphone_inputs {
            self.merge_microphone_inputs = value;
            if value && patch.priority_microphone_inputs != Some(true) {
                self.priority_microphone_inputs = false;
            }
        }
        if let Some(value) = patch.priority_microphone_inputs {
            self.priority_microphone_inputs = value;
            if value {
                self.merge_microphone_inputs = false;
            }
        }
        if let Some(value) = patch.save_root {
            self.save_root_confirmed = !value.trim().is_empty();
            self.save_root = value;
        }
        if let Some(value) = patch.diagnostic_logging_enabled {
            self.diagnostic_logging_enabled = value;
        }
        if let Some(value) = patch.audio_format {
            self.audio_format = value;
        }
        if let Some(value) = patch.audio_bitrate_kbps {
            self.audio_bitrate_kbps = clamp_audio_bitrate_kbps(value);
        }
        if let Some(value) = patch.discard_transcript_audio {
            self.discard_transcript_audio = value;
        }
        if let Some(value) = patch.threshold_dbfs {
            self.threshold_dbfs = clamp_threshold_dbfs(value);
        }
        if let Some(value) = patch.calibration_completed {
            self.calibration_completed = value;
        }
        if let Some(value) = patch.attack_ms {
            self.attack_ms = clamp_ms(value, 50, 2_000);
        }
        if let Some(value) = patch.release_ms {
            self.release_ms = clamp_ms(value, 250, 5_000);
        }
        if let Some(value) = patch.pre_roll_ms {
            self.pre_roll_ms = clamp_ms(value, 0, 1_500);
        }
        if let Some(value) = patch.lead_in_padding_ms {
            self.lead_in_padding_ms = clamp_ms(value, 0, 2_000);
        }
        if let Some(value) = patch.post_roll_ms {
            self.post_roll_ms = clamp_ms(value, 0, 2_000);
        }
        if let Some(value) = patch.min_chunk_ms {
            self.min_chunk_ms = clamp_ms(value, 100, 5_000);
        }
        if let Some(value) = patch.max_chunk_ms {
            self.max_chunk_ms = clamp_ms(value, 10_000, 900_000);
        }
        if let Some(value) = patch.selected_model {
            self.selected_model = value;
        }
        if let Some(value) = patch.meeting_model {
            self.meeting_model = value.trim().to_string();
        }
        if let Some(mut value) = patch.transcription_options {
            value.fallback_model_id = value
                .fallback_model_id
                .map(|model_id| model_id.trim().to_string())
                .filter(|model_id| !model_id.is_empty());
            self.transcription_options = value;
        }
        if let Some(value) = patch.model_directory {
            self.model_directory = value;
        }
        if let Some(value) = patch.dictionary_enabled {
            self.dictionary_enabled = value;
        }
        if let Some(value) = patch.dictionary {
            self.dictionary = normalize_dictionary(value);
        }
        if let Some(value) = patch.vad_enabled {
            self.vad_enabled = value;
        }
        if let Some(value) = patch.voice_auto_level_enabled {
            self.voice_auto_level_enabled = value;
        }
        if let Some(value) = patch.launch_at_login {
            self.launch_at_login = value;
        }
        if let Some(value) = patch.start_live_input_on_launch {
            self.start_live_input_on_launch = value;
        }
        if let Some(value) = patch.permission_onboarding_seen {
            self.permission_onboarding_seen = value;
        }
        if let Some(value) = patch.input_monitoring_enabled {
            self.input_monitoring_enabled = value;
        }
        if let Some(value) = patch.auto_transcript_input_enabled {
            self.auto_transcript_input_enabled = value;
        }
        if let Some(mut value) = patch.live_transcription_webhook {
            value.endpoint_url = value.endpoint_url.trim().to_string();
            self.live_transcription_webhook = value;
        }
        if let Some(value) = patch.auto_transcript_input_trailing_space {
            self.auto_transcript_input_trailing_space = value;
        }
        if let Some(value) = patch.auto_transcript_input_model {
            self.auto_transcript_input_model = value.trim().to_string();
        }
        if let Some(value) = patch.auto_transcript_input_final_only {
            self.auto_transcript_input_final_only = value;
        }
        if let Some(value) = patch.dictation_enabled {
            self.dictation_enabled = value;
        }
        if let Some(value) = patch.dictation_shortcut {
            let normalized = value.trim().to_lowercase();
            self.dictation_shortcut = if normalized.is_empty() {
                default_dictation_shortcut()
            } else {
                normalized
            };
        }
        if let Some(value) = patch.dictation_language {
            self.dictation_language = value;
        }
        if let Some(value) = patch.dictation_toggle_shortcut {
            self.dictation_toggle_shortcut = value.trim().to_lowercase();
        }
        if let Some(value) = patch.dictation_start_sound {
            self.dictation_start_sound = value;
        }
        if let Some(value) = patch.dictation_stop_sound {
            self.dictation_stop_sound = value;
        }
        if let Some(value) = patch.dictation_end_sound {
            self.dictation_end_sound = value;
        }
        if let Some(value) = patch.dictation_cue_volume {
            self.dictation_cue_volume = value;
        }
        if let Some(value) = patch.dictation_bubble_position {
            self.dictation_bubble_position = value;
        }
        if let Some(value) = patch.dictation_bubble_background_color {
            self.dictation_bubble_background_color = normalize_solid_background_color(&value);
        }
        if let Some(value) = patch.dictation_bubble_background_style {
            self.dictation_bubble_background_style = value;
        }
        if let Some(value) = patch.dictation_bubble_text_outline_width_px {
            self.dictation_bubble_text_outline_width_px =
                value.min(DICTATION_BUBBLE_TEXT_OUTLINE_MAX_PX);
        }
        if let Some(value) = patch.dictation_bubble_text_outline_color {
            self.dictation_bubble_text_outline_color =
                normalize_hex_color(&value, default_overlay_text_outline_color);
        }
        if let Some(value) = patch.dictation_bubble_background_opacity {
            self.dictation_bubble_background_opacity = value.clamp(
                FLOATING_OVERLAY_BACKGROUND_OPACITY_MIN,
                FLOATING_OVERLAY_BACKGROUND_OPACITY_MAX,
            );
        }
        if let Some(value) = patch.dictation_model {
            self.dictation_model = value.trim().to_string();
        }
        if let Some(value) = patch.dictation_copy_to_clipboard {
            self.dictation_copy_to_clipboard = value;
        }
        if let Some(value) = patch.dictation_remove_trailing_space {
            self.dictation_remove_trailing_space = value;
        }
        if let Some(value) = patch.show_dock_icon {
            self.show_dock_icon = value;
        }
        if let Some(value) = patch.show_tray_icon {
            self.show_tray_icon = value;
        }
        if let Some(value) = patch.tray_left_click_action {
            self.tray_left_click_action = value;
        }
        if let Some(value) = patch.show_menu_bar_level {
            self.show_menu_bar_level = value;
        }
        if let Some(value) = patch.show_menu_bar_level_unit {
            self.show_menu_bar_level_unit = value;
        }
        if let Some(value) = patch.menu_bar_level_colored {
            self.menu_bar_level_colored = value;
        }
        if let Some(value) = patch.show_floating_overlay {
            self.show_floating_overlay = value;
        }
        if let Some(value) = patch.subtitle_source_mode {
            self.subtitle_source_mode = value;
        }
        if let Some(value) = patch.floating_overlay_position {
            self.floating_overlay_position = value;
        }
        if let Some(value) = patch.floating_overlay_font_size_px {
            self.floating_overlay_font_size_px = value.clamp(
                FLOATING_OVERLAY_FONT_SIZE_MIN_PX,
                FLOATING_OVERLAY_FONT_SIZE_MAX_PX,
            );
        }
        if let Some(value) = patch.floating_overlay_text_color {
            self.floating_overlay_text_color = value;
        }
        if let Some(value) = patch.floating_overlay_background_color {
            self.floating_overlay_background_color = normalize_solid_background_color(&value);
        }
        if let Some(value) = patch.floating_overlay_background_opacity {
            self.floating_overlay_background_opacity = value.clamp(
                FLOATING_OVERLAY_BACKGROUND_OPACITY_MIN,
                FLOATING_OVERLAY_BACKGROUND_OPACITY_MAX,
            );
        }
        if let Some(value) = patch.subtitle_background_style {
            self.subtitle_background_style = value;
        }
        if let Some(value) = patch.subtitle_text_outline_width_px {
            self.subtitle_text_outline_width_px = value.min(SUBTITLE_TEXT_OUTLINE_MAX_PX);
        }
        if let Some(value) = patch.subtitle_text_outline_color {
            self.subtitle_text_outline_color =
                normalize_hex_color(&value, default_overlay_text_outline_color);
        }
        if let Some(value) = patch.subtitle_duration_seconds {
            self.subtitle_duration_seconds =
                value.clamp(SUBTITLE_DURATION_MIN_SECONDS, SUBTITLE_DURATION_MAX_SECONDS);
        }
        if let Some(value) = patch.subtitle_animation {
            self.subtitle_animation = value;
        }
        if let Some(value) = patch.subtitle_padding_horizontal_px {
            self.subtitle_padding_horizontal_px = value.min(SUBTITLE_PADDING_MAX_PX);
        }
        if let Some(value) = patch.subtitle_padding_vertical_px {
            self.subtitle_padding_vertical_px = value.min(SUBTITLE_PADDING_MAX_PX);
        }
        if let Some(value) = patch.subtitle_border_width_px {
            self.subtitle_border_width_px = value.min(SUBTITLE_BORDER_WIDTH_MAX_PX);
        }
        if let Some(value) = patch.subtitle_border_color {
            self.subtitle_border_color = normalize_hex_color(&value, default_subtitle_border_color);
        }
        if let Some(value) = patch.subtitle_border_radius_px {
            self.subtitle_border_radius_px = value.min(SUBTITLE_BORDER_RADIUS_MAX_PX);
        }
        if let Some(value) = patch.subtitle_max_width_px {
            self.subtitle_max_width_px = value.min(SUBTITLE_WIDTH_MAX_PX);
        }
        match (
            patch
                .subtitle_min_height_px
                .map(|value| value.min(SUBTITLE_HEIGHT_MAX_PX)),
            patch
                .subtitle_max_height_px
                .map(|value| value.min(SUBTITLE_HEIGHT_MAX_PX)),
        ) {
            (Some(minimum), Some(maximum)) => {
                self.subtitle_min_height_px = minimum.min(maximum);
                self.subtitle_max_height_px = minimum.max(maximum);
            }
            (Some(minimum), None) => {
                self.subtitle_min_height_px = minimum;
                self.subtitle_max_height_px = self.subtitle_max_height_px.max(minimum);
            }
            (None, Some(maximum)) => {
                self.subtitle_max_height_px = maximum;
                self.subtitle_min_height_px = self.subtitle_min_height_px.min(maximum);
            }
            (None, None) => {}
        }
        if let Some(value) = patch.theme_mode {
            self.theme_mode = value;
        }
        if let Some(value) = patch.theme_primary_color {
            self.theme_primary_color = value;
        }
        if let Some(value) = patch.interface_zoom
            && (INTERFACE_ZOOM_MIN..=INTERFACE_ZOOM_MAX).contains(&value)
        {
            self.interface_zoom = value;
        }
        if let Some(value) = patch.interface_density {
            self.interface_density = value;
        }
        if let Some(value) = patch.app_language {
            self.app_language = value;
        }
        if let Some(value) = patch.system_audio_enabled {
            self.system_audio_enabled = value;
        }
        if let Some(value) = patch.autoplay_next_transcript {
            self.autoplay_next_transcript = value;
        }
        if let Some(value) = patch.openrouter_model {
            self.openrouter_model = if value.trim().is_empty() {
                default_openrouter_model()
            } else {
                value.trim().to_string()
            };
        }
        if let Some(value) = patch.llm_summary_prompt_template {
            self.llm_summary_prompt_template = if value.trim().is_empty() {
                default_llm_summary_prompt_template()
            } else {
                value
            };
        }
        if let Some(value) = patch.llm_report_prompt_template {
            self.llm_report_prompt_template = if value.trim().is_empty() {
                default_llm_report_prompt_template()
            } else {
                value
            };
        }
        if let Some(value) = patch.llm_max_iterations {
            self.llm_max_iterations = clamp_llm_max_iterations(value);
        }
        if let Some(list) = patch.custom_sources {
            self.custom_sources = normalize_custom_sources(list);
        }
        if let Some(list) = patch.source_auto_prompt {
            // Normalize against the known source list: drop unknown ids.
            self.source_auto_prompt = list
                .into_iter()
                .filter(|entry| source_id_is_known(self, &entry.source_id))
                .collect();
        }
        if !chooses_cycle_shortcut {
            self.yield_default_cycle_shortcut();
        }
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            live_transcription_webhook: LiveTranscriptionWebhookSettings::default(),
            recording_enabled: true,
            transcription_enabled: true,
            transcription_language: TranscriptionLanguage::Ko,
            transcription_language_hints: default_transcription_language_hints(),
            suppress_low_confidence_transcripts: true,
            pause_all: false,
            selected_microphone: "default".to_string(),
            selected_microphone_label: "System Default".to_string(),
            microphone_priority: default_microphone_priority(),
            capture_microphones: default_capture_microphones(),
            merge_microphone_inputs: default_merge_microphone_inputs(),
            priority_microphone_inputs: false,
            save_root: "~/Documents/WakeNote".to_string(),
            save_root_confirmed: false,
            diagnostic_logging_enabled: false,
            audio_format: AudioFormat::M4a,
            audio_bitrate_kbps: default_audio_bitrate_kbps(),
            discard_transcript_audio: false,
            threshold_dbfs: -40.0,
            calibration_completed: false,
            attack_ms: 200,
            release_ms: 1_000,
            pre_roll_ms: 400,
            lead_in_padding_ms: default_lead_in_padding_ms(),
            post_roll_ms: 400,
            min_chunk_ms: 800,
            max_chunk_ms: 180_000,
            selected_model: TINY_ASR_MODEL_ID.to_string(),
            meeting_model: String::new(),
            transcription_options: TranscriptionOptions::default(),
            model_directory: default_model_directory(),
            dictionary_enabled: true,
            dictionary: Vec::new(),
            vad_enabled: false,
            voice_auto_level_enabled: true,
            launch_at_login: false,
            start_live_input_on_launch: true,
            permission_onboarding_seen: false,
            input_monitoring_enabled: false,
            auto_transcript_input_enabled: false,
            auto_transcript_input_trailing_space: false,
            auto_transcript_input_model: String::new(),
            auto_transcript_input_final_only: false,
            text_transform_provider: ChatProvider::default(),
            summary_provider: ChatProvider::default(),
            detailed_report_provider: ChatProvider::default(),
            text_transform_model: String::new(),
            subtitle_translation_enabled: false,
            subtitle_translation_language: default_translation_language(),
            transcription_translation_enabled: false,
            transcription_translation_language: None,
            dictation_translation_enabled: false,
            dictation_translation_language: default_translation_language(),
            dictation_mode: default_output_mode(),
            transcription_mode: default_output_mode(),
            mode_prompts: BTreeMap::new(),
            custom_modes: Vec::new(),
            mode_order: Vec::new(),
            mode_shortcuts: BTreeMap::new(),
            mode_cycle_shortcut: default_mode_cycle_shortcut(),
            dictation_natural_wording: false,
            enhance_prompt_enabled: false,
            enhance_prompt_shortcut: default_enhance_prompt_shortcut(),
            dictation_enhance_prompt: false,
            dictation_enabled: false,
            dictation_shortcut: default_dictation_shortcut(),
            dictation_toggle_shortcut: String::new(),
            dictation_language: default_dictation_language(),
            dictation_start_sound: DictationCueSound::default(),
            dictation_stop_sound: DictationCueSound::default(),
            dictation_end_sound: DictationCueSound::default(),
            dictation_cue_volume: DictationCueVolume::default(),
            dictation_bubble_position: DictationBubblePosition::default(),
            dictation_bubble_background_color: default_dictation_bubble_background_color(),
            dictation_bubble_background_opacity: default_dictation_bubble_background_opacity(),
            dictation_bubble_background_style: OverlayBackgroundStyle::default(),
            dictation_bubble_text_outline_width_px: 0,
            dictation_bubble_text_outline_color: default_overlay_text_outline_color(),
            dictation_model: String::new(),
            dictation_copy_to_clipboard: default_dictation_copy_to_clipboard(),
            dictation_remove_trailing_space: false,
            show_dock_icon: true,
            show_tray_icon: true,
            tray_left_click_action: default_tray_left_click_action(),
            show_menu_bar_level: false,
            show_menu_bar_level_unit: true,
            menu_bar_level_colored: false,
            show_floating_overlay: false,
            subtitle_source_mode: SubtitleSourceMode::default(),
            floating_overlay_position: FloatingOverlayPosition::Top,
            floating_overlay_font_size_px: default_floating_overlay_font_size_px(),
            floating_overlay_text_color: default_floating_overlay_text_color(),
            floating_overlay_background_color: default_floating_overlay_background_color(),
            floating_overlay_background_opacity: default_floating_overlay_background_opacity(),
            subtitle_background_style: OverlayBackgroundStyle::default(),
            subtitle_text_outline_width_px: 0,
            subtitle_text_outline_color: default_overlay_text_outline_color(),
            subtitle_duration_seconds: default_subtitle_duration_seconds(),
            subtitle_animation: SubtitleAnimation::default(),
            subtitle_padding_horizontal_px: default_subtitle_padding_horizontal_px(),
            subtitle_padding_vertical_px: default_subtitle_padding_vertical_px(),
            subtitle_border_width_px: default_subtitle_border_width_px(),
            subtitle_border_color: default_subtitle_border_color(),
            subtitle_border_radius_px: default_subtitle_border_radius_px(),
            subtitle_max_width_px: default_subtitle_max_width_px(),
            subtitle_min_height_px: default_subtitle_min_height_px(),
            subtitle_max_height_px: default_subtitle_max_height_px(),
            theme_mode: ThemeMode::Dark,
            theme_primary_color: "#000".to_string(),
            interface_zoom: default_interface_zoom(),
            interface_density: InterfaceDensity::default(),
            app_language: AppLanguage::default(),
            system_audio_enabled: false,
            autoplay_next_transcript: false,
            openrouter_model: default_openrouter_model(),
            llm_summary_prompt_template: default_llm_summary_prompt_template(),
            llm_report_prompt_template: default_llm_report_prompt_template(),
            llm_max_iterations: default_llm_max_iterations(),
            source_auto_prompt: Vec::new(),
            custom_sources: Vec::new(),
        }
    }
}

impl AppSettings {
    pub fn effective_meeting_model(&self) -> &str {
        self.meeting_model_among(&crate::commands::model_registry_snapshot(expand_user_path(
            &self.model_directory,
        )))
    }

    /// Mirrors `resolveMeetingModelId` in src/lib/models.ts.
    fn meeting_model_among(&self, models: &[ModelDescriptor]) -> &str {
        [self.meeting_model.trim(), self.selected_model.as_str()]
            .into_iter()
            .find(|id| {
                models
                    .iter()
                    .any(|model| model.id == *id && can_transcribe_meetings(model))
            })
            .unwrap_or(TINY_ASR_MODEL_ID)
    }

    pub fn effective_dictation_model(&self) -> &str {
        let configured = self.dictation_model.trim();
        if configured.is_empty() {
            &self.selected_model
        } else {
            configured
        }
    }

    pub fn effective_text_transform_model(&self) -> &str {
        if self.text_transform_model.trim().is_empty() {
            &self.openrouter_model
        } else {
            self.text_transform_model.trim()
        }
    }

    /// Streaming auto-type types stable partials, so it shortens microphone
    /// chunks and may switch their model. Final-only auto-type leaves both alone.
    pub fn auto_type_streams_partials(&self) -> bool {
        // Auto-type is append-only and cannot retract words the editor may replace.
        self.auto_transcript_input_enabled
            && !self.auto_transcript_input_final_only
            && self.transcription_mode == AS_SPOKEN_MODE
    }

    pub fn effective_auto_type_model(&self) -> &str {
        if self.auto_type_streams_partials() && !self.auto_transcript_input_model.trim().is_empty()
        {
            self.auto_transcript_input_model.trim()
        } else {
            &self.selected_model
        }
    }

    pub fn tray_right_click_action(&self) -> TrayClickAction {
        match self.tray_left_click_action {
            TrayClickAction::TogglePause => TrayClickAction::OpenMenu,
            TrayClickAction::OpenMenu => TrayClickAction::TogglePause,
        }
    }

    pub fn effective_floating_overlay_position(&self) -> FloatingOverlayPosition {
        if self.live_subtitles_enabled() {
            self.floating_overlay_position
        } else {
            FloatingOverlayPosition::Off
        }
    }

    pub fn live_subtitles_enabled(&self) -> bool {
        self.show_floating_overlay
            && matches!(
                self.subtitle_source_mode,
                SubtitleSourceMode::LiveTranscription | SubtitleSourceMode::Both
            )
    }

    pub fn dictation_subtitles_enabled(&self) -> bool {
        self.show_floating_overlay
            && matches!(
                self.subtitle_source_mode,
                SubtitleSourceMode::Dictation | SubtitleSourceMode::Both
            )
    }

    pub fn effective_dictation_subtitle_position(&self) -> FloatingOverlayPosition {
        if self.dictation_subtitles_enabled() {
            self.floating_overlay_position
        } else {
            FloatingOverlayPosition::Off
        }
    }

    pub fn floating_overlay_caption_style(&self) -> FloatingOverlayCaptionStyle {
        let (min_height_px, max_height_px) =
            if self.subtitle_min_height_px <= self.subtitle_max_height_px {
                (self.subtitle_min_height_px, self.subtitle_max_height_px)
            } else {
                (self.subtitle_max_height_px, self.subtitle_min_height_px)
            };
        FloatingOverlayCaptionStyle {
            font_size_px: self.floating_overlay_font_size_px,
            text_color: self.floating_overlay_text_color.clone(),
            text_outline_width_px: self
                .subtitle_text_outline_width_px
                .min(SUBTITLE_TEXT_OUTLINE_MAX_PX),
            text_outline_color: normalize_hex_color(
                &self.subtitle_text_outline_color,
                default_overlay_text_outline_color,
            ),
            background_style: self.subtitle_background_style,
            background_color: self.floating_overlay_background_color.clone(),
            background_opacity: self.floating_overlay_background_opacity,
            animation: self.subtitle_animation,
            duration_seconds: self.subtitle_duration_seconds,
            padding_horizontal_px: self
                .subtitle_padding_horizontal_px
                .min(SUBTITLE_PADDING_MAX_PX),
            padding_vertical_px: self
                .subtitle_padding_vertical_px
                .min(SUBTITLE_PADDING_MAX_PX),
            border_width_px: self
                .subtitle_border_width_px
                .min(SUBTITLE_BORDER_WIDTH_MAX_PX),
            border_color: normalize_hex_color(
                &self.subtitle_border_color,
                default_subtitle_border_color,
            ),
            border_radius_px: self
                .subtitle_border_radius_px
                .min(SUBTITLE_BORDER_RADIUS_MAX_PX),
            max_width_px: self.subtitle_max_width_px.min(SUBTITLE_WIDTH_MAX_PX),
            min_height_px: min_height_px.min(SUBTITLE_HEIGHT_MAX_PX),
            max_height_px: max_height_px.min(SUBTITLE_HEIGHT_MAX_PX),
        }
    }

    pub fn dictation_overlay_style(&self) -> DictationOverlayStyle {
        DictationOverlayStyle {
            text_outline_width_px: self
                .dictation_bubble_text_outline_width_px
                .min(DICTATION_BUBBLE_TEXT_OUTLINE_MAX_PX),
            text_outline_color: normalize_hex_color(
                &self.dictation_bubble_text_outline_color,
                default_overlay_text_outline_color,
            ),
            background_style: self.dictation_bubble_background_style,
            background_color: self.dictation_bubble_background_color.clone(),
            background_opacity: self.dictation_bubble_background_opacity,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ModelStatus, TranscriptionContext, default_model_registry};

    #[test]
    fn a_saved_vietnamese_setting_round_trips_as_vi() {
        let language: TranscriptionLanguage = serde_json::from_str(r#""vi""#).unwrap();
        assert_eq!(language, TranscriptionLanguage::Vi);
        assert_eq!(serde_json::to_string(&language).unwrap(), r#""vi""#);
        assert_eq!(language.whisper_code(), Some("vi"));
    }

    #[test]
    fn transcript_translation_defaults_to_not_set_and_preserves_saved_targets() {
        let settings = AppSettings::default();
        assert_eq!(settings.transcription_translation_language, None);
        assert!(!settings.transcription_translation_enabled);
        let mut stored = serde_json::to_value(settings).unwrap();
        stored
            .as_object_mut()
            .unwrap()
            .remove("transcription_translation_language");
        let restored: AppSettings = serde_json::from_value(stored.clone()).unwrap();
        assert_eq!(restored.transcription_translation_language, None);
        stored["transcription_translation_language"] = serde_json::json!("ja");
        stored["transcription_translation_enabled"] = serde_json::json!(true);
        let restored: AppSettings = serde_json::from_value(stored.clone()).unwrap();
        assert_eq!(
            restored.transcription_translation_language,
            Some(TranscriptionLanguage::Ja)
        );
        assert!(restored.transcription_translation_enabled);
        stored["transcription_translation_language"] = serde_json::json!("auto");
        let restored: AppSettings = serde_json::from_value(stored).unwrap();
        assert_eq!(restored.transcription_translation_language, None);
    }

    #[test]
    fn transcript_translation_distinguishes_omitted_and_null_patches() {
        let mut settings = AppSettings::default();
        settings.apply_patch(
            serde_json::from_value(serde_json::json!({
                "transcription_translation_language": "en",
                "transcription_translation_enabled": true,
            }))
            .unwrap(),
        );
        settings.apply_patch(
            serde_json::from_value(serde_json::json!({
                "launch_at_login": true,
            }))
            .unwrap(),
        );
        assert_eq!(
            settings.transcription_translation_language,
            Some(TranscriptionLanguage::En)
        );
        assert!(settings.transcription_translation_enabled);
        assert!(
            serde_json::to_value(SettingsPatch::default())
                .unwrap()
                .get("transcription_translation_language")
                .is_none()
        );
        let clear: SettingsPatch = serde_json::from_value(serde_json::json!({
            "transcription_translation_language": null,
        }))
        .unwrap();
        assert_eq!(clear.transcription_translation_language, Some(None));
        assert_eq!(
            serde_json::to_value(&clear).unwrap()["transcription_translation_language"],
            serde_json::Value::Null
        );
        settings.apply_patch(clear);
        assert_eq!(settings.transcription_translation_language, None);
        assert!(!settings.transcription_translation_enabled);
        let restored: AppSettings =
            serde_json::from_value(serde_json::to_value(&settings).unwrap()).unwrap();
        assert_eq!(restored.transcription_translation_language, None);
        settings.apply_patch(SettingsPatch {
            transcription_translation_enabled: Some(true),
            ..SettingsPatch::default()
        });
        assert!(!settings.transcription_translation_enabled);
        assert_eq!(
            settings.subtitle_translation_language,
            TranscriptionLanguage::Ko
        );
        assert_eq!(
            settings.dictation_translation_language,
            TranscriptionLanguage::Ko
        );
    }

    #[test]
    fn language_hints_default_for_new_and_legacy_settings() {
        let settings = AppSettings::default();
        let expected = vec![TranscriptionLanguage::En, TranscriptionLanguage::Ko];
        assert_eq!(settings.transcription_language_hints, expected);
        let mut legacy = serde_json::to_value(settings).unwrap();
        legacy
            .as_object_mut()
            .unwrap()
            .remove("transcription_language_hints");
        let restored: AppSettings = serde_json::from_value(legacy).unwrap();
        assert_eq!(restored.transcription_language_hints, expected);
    }

    #[test]
    fn language_hints_preserve_explicit_auto_detection_and_normalize_patches() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            transcription_language_hints: Some(vec![
                TranscriptionLanguage::Ja,
                TranscriptionLanguage::Auto,
                TranscriptionLanguage::En,
                TranscriptionLanguage::Ja,
            ]),
            ..SettingsPatch::default()
        });
        assert_eq!(
            settings.transcription_language_hints,
            vec![TranscriptionLanguage::Ja, TranscriptionLanguage::En]
        );
        settings.apply_patch(SettingsPatch {
            transcription_language_hints: Some(Vec::new()),
            ..SettingsPatch::default()
        });
        let restored: AppSettings =
            serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert!(restored.transcription_language_hints.is_empty());
        let mut stored = serde_json::to_value(settings).unwrap();
        stored["transcription_language_hints"] = serde_json::json!(["en", "auto", "ko", "en"]);
        let restored: AppSettings = serde_json::from_value(stored).unwrap();
        assert_eq!(
            restored.transcription_language_hints,
            default_transcription_language_hints()
        );
    }

    #[test]
    fn patch_applies_plain_boolean_preferences() {
        type Case = (&'static str, SettingsPatch, fn(&AppSettings) -> bool, bool);
        let cases: [Case; 9] = [
            (
                "system_audio_enabled",
                SettingsPatch {
                    system_audio_enabled: Some(true),
                    ..Default::default()
                },
                |settings| settings.system_audio_enabled,
                false,
            ),
            (
                "discard_transcript_audio",
                SettingsPatch {
                    discard_transcript_audio: Some(true),
                    ..Default::default()
                },
                |settings| settings.discard_transcript_audio,
                false,
            ),
            (
                "diagnostic_logging_enabled",
                SettingsPatch {
                    diagnostic_logging_enabled: Some(true),
                    ..Default::default()
                },
                |settings| settings.diagnostic_logging_enabled,
                false,
            ),
            (
                "autoplay_next_transcript",
                SettingsPatch {
                    autoplay_next_transcript: Some(true),
                    ..Default::default()
                },
                |settings| settings.autoplay_next_transcript,
                false,
            ),
            (
                "auto_transcript_input_enabled",
                SettingsPatch {
                    auto_transcript_input_enabled: Some(true),
                    ..Default::default()
                },
                |settings| settings.auto_transcript_input_enabled,
                false,
            ),
            (
                "auto_transcript_input_trailing_space",
                SettingsPatch {
                    auto_transcript_input_trailing_space: Some(true),
                    ..Default::default()
                },
                |settings| settings.auto_transcript_input_trailing_space,
                false,
            ),
            (
                "auto_transcript_input_final_only",
                SettingsPatch {
                    auto_transcript_input_final_only: Some(true),
                    ..Default::default()
                },
                |settings| settings.auto_transcript_input_final_only,
                false,
            ),
            (
                "dictation_copy_to_clipboard",
                SettingsPatch {
                    dictation_copy_to_clipboard: Some(false),
                    ..Default::default()
                },
                |settings| settings.dictation_copy_to_clipboard,
                true,
            ),
            (
                "dictation_remove_trailing_space",
                SettingsPatch {
                    dictation_remove_trailing_space: Some(true),
                    ..Default::default()
                },
                |settings| settings.dictation_remove_trailing_space,
                false,
            ),
        ];

        for (name, patch, value, default) in cases {
            let mut settings = AppSettings::default();
            assert_eq!(value(&settings), default, "{name} default");
            settings.apply_patch(patch);
            assert_eq!(value(&settings), !default, "{name} patched");
        }
    }

    #[test]
    fn patch_sets_input_monitoring_without_restarting_live_capture() {
        let mut settings = AppSettings::default();
        assert!(!settings.input_monitoring_enabled);

        let action = live_capture_runtime_action_for_patch(
            &settings,
            &SettingsPatch {
                input_monitoring_enabled: Some(true),
                ..Default::default()
            },
        );
        assert_eq!(action, LiveCaptureRuntimeAction::Unchanged);

        settings.apply_patch(SettingsPatch {
            input_monitoring_enabled: Some(true),
            ..Default::default()
        });
        assert!(settings.input_monitoring_enabled);
    }

    #[test]
    fn opt_in_audio_surfaces_default_to_off() {
        let settings = AppSettings::default();

        assert!(!settings.input_monitoring_enabled);
        assert!(!settings.show_floating_overlay);
        assert_eq!(
            settings.effective_floating_overlay_position(),
            FloatingOverlayPosition::Off
        );
    }

    #[test]
    fn patch_sets_show_menu_bar_level() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            show_menu_bar_level: Some(true),
            ..Default::default()
        });
        assert!(settings.show_menu_bar_level);
        assert!(settings.show_menu_bar_level_unit);

        settings.apply_patch(SettingsPatch {
            show_menu_bar_level_unit: Some(false),
            ..Default::default()
        });
        assert!(!settings.show_menu_bar_level_unit);

        assert!(!settings.menu_bar_level_colored);
        settings.apply_patch(SettingsPatch {
            menu_bar_level_colored: Some(true),
            ..Default::default()
        });
        assert!(settings.menu_bar_level_colored);
    }

    #[test]
    fn patch_clamps_llm_iterations_to_supported_range() {
        let mut settings = AppSettings::default();

        settings.apply_patch(SettingsPatch {
            llm_max_iterations: Some(0),
            ..Default::default()
        });
        assert_eq!(settings.llm_max_iterations, 1);

        settings.apply_patch(SettingsPatch {
            llm_max_iterations: Some(30),
            ..Default::default()
        });
        assert_eq!(settings.llm_max_iterations, 30);

        settings.apply_patch(SettingsPatch {
            llm_max_iterations: Some(99),
            ..Default::default()
        });
        assert_eq!(settings.llm_max_iterations, 30);
    }

    #[test]
    fn patch_trims_openrouter_model_and_restores_blank_templates() {
        let mut settings = AppSettings::default();

        settings.apply_patch(SettingsPatch {
            openrouter_model: Some("  z-ai/glm-5.2  ".into()),
            llm_summary_prompt_template: Some("custom {{transcripts}}".into()),
            llm_report_prompt_template: Some(" ".into()),
            ..Default::default()
        });

        assert_eq!(settings.openrouter_model, "z-ai/glm-5.2");
        assert_eq!(
            settings.llm_summary_prompt_template,
            "custom {{transcripts}}"
        );
        assert_eq!(
            settings.llm_report_prompt_template,
            default_llm_report_prompt_template()
        );
    }

    #[test]
    fn tray_click_actions_default_to_menu_and_swap_by_patch() {
        let mut settings = AppSettings::default();
        assert_eq!(settings.tray_left_click_action, TrayClickAction::OpenMenu);
        assert_eq!(
            settings.tray_right_click_action(),
            TrayClickAction::TogglePause
        );

        settings.apply_patch(SettingsPatch {
            tray_left_click_action: Some(TrayClickAction::TogglePause),
            ..Default::default()
        });
        assert_eq!(
            settings.tray_left_click_action,
            TrayClickAction::TogglePause
        );
        assert_eq!(
            settings.tray_right_click_action(),
            TrayClickAction::OpenMenu
        );

        settings.apply_patch(SettingsPatch {
            tray_left_click_action: Some(TrayClickAction::OpenMenu),
            ..Default::default()
        });
        assert_eq!(settings.tray_left_click_action, TrayClickAction::OpenMenu);
        assert_eq!(
            settings.tray_right_click_action(),
            TrayClickAction::TogglePause
        );
    }

    #[test]
    fn text_size_steps_through_the_sizes_that_fit() {
        for (current, widest, larger, expected) in [
            (100, 300, true, 110),
            (290, 300, true, 300),
            (300, 300, true, 300),
            (100, 300, false, 90),
            (60, 300, false, 50),
            (50, 300, false, 50),
            // Any other size moves to the next multiple of ten.
            (125, 300, true, 130),
            (125, 300, false, 120),
            // A narrow window shows 223% of the chosen 260%.
            (220, 223, true, 220),
            (260, 223, false, 220),
            (260, 223, true, 260),
        ] {
            assert_eq!(
                stepped_interface_zoom(current, widest, larger),
                expected,
                "{current} {widest} {larger}"
            );
        }

        let mut settings = AppSettings::default();
        for (chosen, kept) in [(50, 50), (300, 300), (49, 300), (301, 300)] {
            settings.apply_patch(SettingsPatch {
                interface_zoom: Some(chosen),
                ..SettingsPatch::default()
            });
            assert_eq!(settings.interface_zoom, kept, "{chosen}");
        }
    }

    #[test]
    fn transcription_options_patch_is_persisted_as_one_snapshot() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            transcription_options: Some(TranscriptionOptions {
                streaming_enabled: true,
                fallback_model_id: Some(" whisper-medium ".into()),
            }),
            ..Default::default()
        });

        assert!(settings.transcription_options.streaming_enabled);
        assert_eq!(
            settings.transcription_options.fallback_model_id.as_deref(),
            Some("whisper-medium")
        );
    }

    #[test]
    fn the_fallback_is_on_until_the_user_turns_it_off() {
        let fallback = |stored: &str| {
            serde_json::from_str::<TranscriptionOptions>(stored)
                .expect(stored)
                .fallback_model_id
        };
        let built_in = Some(TINY_ASR_MODEL_ID.to_string());

        assert_eq!(TranscriptionOptions::default().fallback_model_id, built_in);
        assert_eq!(fallback("{}"), built_in);
        assert_eq!(fallback(r#"{"fallback_model_id": null}"#), None);
        assert_eq!(
            fallback(r#"{"fallback_model_id": "soniox-async-v5"}"#).as_deref(),
            Some("soniox-async-v5")
        );
        assert_eq!(
            fallback(
                r#"{"cost_limit_fallback_enabled": true, "cost_limit_fallback_model_id": "whisper-small"}"#
            )
            .as_deref(),
            Some("whisper-small")
        );
        for unused in [
            r#"{"cost_limit_fallback_enabled": false, "cost_limit_fallback_model_id": "whisper-small"}"#,
            r#"{"cost_limit_fallback_enabled": true, "cost_limit_fallback_model_id": null}"#,
        ] {
            assert_eq!(fallback(unused), built_in, "{unused}");
        }

        let off = TranscriptionOptions {
            fallback_model_id: None,
            ..Default::default()
        };
        let saved = serde_json::to_string(&off).expect("save");
        assert_eq!(fallback(&saved), None);
    }

    #[test]
    fn meetings_follow_the_transcription_model_until_one_is_chosen() {
        let models = tempfile::tempdir().expect("models");
        std::fs::write(models.path().join("whisper-medium.bin"), b"model").expect("model");
        let mut settings = AppSettings {
            model_directory: models.path().to_string_lossy().into_owned(),
            ..AppSettings::default()
        };
        assert_eq!(settings.meeting_model, "");
        assert_eq!(settings.effective_meeting_model(), TINY_ASR_MODEL_ID);

        settings.selected_model = "whisper-medium".into();
        assert_eq!(settings.effective_meeting_model(), "whisper-medium");

        settings.apply_patch(SettingsPatch {
            meeting_model: Some("  soniox-async-v5  ".into()),
            ..Default::default()
        });
        assert_eq!(settings.meeting_model, "soniox-async-v5");
        assert_eq!(settings.selected_model, "whisper-medium");
        assert_eq!(settings.effective_meeting_model(), "soniox-async-v5");

        settings.apply_patch(SettingsPatch {
            meeting_model: Some("   ".into()),
            ..Default::default()
        });
        assert_eq!(settings.meeting_model, "");
        assert_eq!(settings.effective_meeting_model(), "whisper-medium");
    }

    #[test]
    fn a_stored_meeting_model_keeps_its_meaning() {
        let mut saved = serde_json::to_value(AppSettings::default()).expect("settings");
        saved["selected_model"] = "openai-gpt-transcribe".into();
        saved["meeting_model"] = TINY_ASR_MODEL_ID.into();
        let settings: AppSettings = serde_json::from_value(saved).expect("saved settings");
        assert_eq!(settings.meeting_model, TINY_ASR_MODEL_ID);
        let models: Vec<_> = default_model_registry()
            .into_values()
            .map(|model| ModelDescriptor {
                status: ModelStatus::Ready,
                ..model
            })
            .collect();
        assert_eq!(settings.meeting_model_among(&models), TINY_ASR_MODEL_ID);
    }

    #[test]
    fn a_model_that_cannot_do_meetings_gives_way_to_one_that_can() {
        let resolve = |meeting: &str, selected: &str, models: &[ModelDescriptor]| {
            AppSettings {
                meeting_model: meeting.into(),
                selected_model: selected.into(),
                ..AppSettings::default()
            }
            .meeting_model_among(models)
            .to_string()
        };
        let mut models: Vec<_> = default_model_registry().into_values().collect();
        let model = |id: &str, models: &[ModelDescriptor]| {
            models
                .iter()
                .position(|model| model.id == id)
                .expect("model")
        };
        let medium = model("whisper-medium", &models);

        // Not downloaded.
        assert_eq!(resolve("", "whisper-medium", &models), TINY_ASR_MODEL_ID);
        assert_eq!(
            resolve("whisper-medium", "soniox-async-v5", &models),
            "soniox-async-v5"
        );
        models[medium].status = ModelStatus::Unloaded;
        assert_eq!(resolve("", "whisper-medium", &models), "whisper-medium");
        // Reads files, but is not offered for meetings.
        models[medium].capabilities.selectable_contexts = vec![TranscriptionContext::File];
        assert_eq!(resolve("", "whisper-medium", &models), TINY_ASR_MODEL_ID);
        assert_eq!(resolve("", "retired-model", &models), TINY_ASR_MODEL_ID);
    }

    #[test]
    fn dictation_customization_patch_is_independent_and_trims_model() {
        let mut settings = AppSettings::default();
        assert_eq!(
            settings.dictation_start_sound,
            DictationCueSound::Alternative
        );
        assert_eq!(
            settings.dictation_stop_sound,
            DictationCueSound::Alternative
        );
        assert_eq!(settings.dictation_end_sound, DictationCueSound::Alternative);
        assert_eq!(settings.dictation_cue_volume, DictationCueVolume::Medium);
        assert_eq!(
            settings.dictation_bubble_position,
            DictationBubblePosition::TopCenter
        );
        assert_eq!(settings.dictation_bubble_background_color, "#000000");
        assert_eq!(settings.dictation_bubble_background_opacity, 88);
        assert_eq!(settings.dictation_model, "");
        assert_eq!(settings.effective_dictation_model(), TINY_ASR_MODEL_ID);

        settings.apply_patch(SettingsPatch {
            dictation_start_sound: Some(DictationCueSound::Alternative),
            dictation_stop_sound: Some(DictationCueSound::Original),
            dictation_end_sound: Some(DictationCueSound::Alternative),
            dictation_cue_volume: Some(DictationCueVolume::Large),
            dictation_bubble_position: Some(DictationBubblePosition::BottomRight),
            dictation_model: Some("  whisper-small  ".into()),
            ..Default::default()
        });

        assert_eq!(
            settings.dictation_start_sound,
            DictationCueSound::Alternative
        );
        assert_eq!(settings.dictation_stop_sound, DictationCueSound::Original);
        assert_eq!(settings.dictation_end_sound, DictationCueSound::Alternative);
        assert_eq!(settings.dictation_cue_volume, DictationCueVolume::Large);
        let serialized = serde_json::to_value(&settings).expect("serialize settings");
        assert_eq!(serialized["dictation_end_sound"], "alternative");
        assert_eq!(serialized["dictation_cue_volume"], "large");
        assert_eq!(
            settings.dictation_bubble_position,
            DictationBubblePosition::BottomRight
        );
        assert_eq!(settings.dictation_model, "whisper-small");
        assert_eq!(settings.effective_dictation_model(), "whisper-small");

        settings.apply_patch(SettingsPatch {
            dictation_model: Some("   ".into()),
            ..Default::default()
        });
        assert_eq!(
            settings.effective_dictation_model(),
            settings.selected_model
        );
    }

    #[test]
    fn final_only_auto_type_keeps_the_transcription_model() {
        let mut settings = AppSettings {
            auto_transcript_input_enabled: true,
            auto_transcript_input_model: "whisper-small".into(),
            selected_model: "whisper-medium".into(),
            ..AppSettings::default()
        };
        assert!(settings.auto_type_streams_partials());
        assert_eq!(settings.effective_auto_type_model(), "whisper-small");

        settings.transcription_mode = "clean".into();
        assert!(!settings.auto_type_streams_partials());
        assert_eq!(settings.effective_auto_type_model(), "whisper-medium");
        settings.transcription_mode = AS_SPOKEN_MODE.into();
        assert!(settings.auto_type_streams_partials());

        settings.auto_transcript_input_final_only = true;
        assert!(!settings.auto_type_streams_partials());
        assert_eq!(settings.effective_auto_type_model(), "whisper-medium");
    }

    #[test]
    fn patch_sets_dictation_fields() {
        let mut settings = AppSettings::default();
        assert!(!settings.dictation_enabled);
        assert_eq!(settings.dictation_shortcut, "ctrl+shift");
        assert_eq!(settings.dictation_language, TranscriptionLanguage::Auto);

        settings.apply_patch(SettingsPatch {
            dictation_enabled: Some(true),
            dictation_shortcut: Some("ctrl+shift+d".to_string()),
            dictation_language: Some(TranscriptionLanguage::En),
            ..Default::default()
        });

        assert!(settings.dictation_enabled);
        assert_eq!(settings.dictation_shortcut, "ctrl+shift+d");
        assert_eq!(settings.dictation_language, TranscriptionLanguage::En);
    }

    #[test]
    fn patch_normalizes_dictation_shortcut() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            dictation_shortcut: Some("  Ctrl+Alt+D  ".to_string()),
            ..Default::default()
        });
        assert_eq!(settings.dictation_shortcut, "ctrl+alt+d");

        settings.apply_patch(SettingsPatch {
            dictation_shortcut: Some("   ".to_string()),
            ..Default::default()
        });
        assert_eq!(settings.dictation_shortcut, default_dictation_shortcut());
    }

    #[test]
    fn default_audio_bitrate_is_96_kbps() {
        assert_eq!(AppSettings::default().audio_bitrate_kbps, 96);
    }

    #[test]
    fn capture_microphone_uid_is_optional_and_round_trips() {
        let legacy: CaptureMicrophoneEntry = serde_json::from_value(serde_json::json!({
            "id": "input-0-usb-mic",
            "label": "USB Mic"
        }))
        .unwrap();
        assert_eq!(legacy.core_audio_uid, None);

        let enriched = CaptureMicrophoneEntry {
            id: legacy.id,
            label: legacy.label,
            core_audio_uid: Some("AppleUSBAudioEngine:USB Mic:1".to_string()),
        };
        let restored: CaptureMicrophoneEntry =
            serde_json::from_value(serde_json::to_value(&enriched).unwrap()).unwrap();
        assert_eq!(restored, enriched);
    }

    #[test]
    fn voice_auto_level_defaults_on_and_persists_off() {
        assert!(AppSettings::default().voice_auto_level_enabled);
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            voice_auto_level_enabled: Some(false),
            ..Default::default()
        });
        assert!(!settings.voice_auto_level_enabled);

        let restored: AppSettings =
            serde_json::from_value(serde_json::to_value(settings).unwrap()).unwrap();
        assert!(!restored.voice_auto_level_enabled);
    }

    #[test]
    fn patch_snaps_audio_bitrate_to_supported_presets() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            audio_bitrate_kbps: Some(128),
            ..Default::default()
        });
        assert_eq!(settings.audio_bitrate_kbps, 128);

        settings.apply_patch(SettingsPatch {
            audio_bitrate_kbps: Some(95),
            ..Default::default()
        });
        assert_eq!(settings.audio_bitrate_kbps, 96);

        settings.apply_patch(SettingsPatch {
            audio_bitrate_kbps: Some(1),
            ..Default::default()
        });
        assert_eq!(settings.audio_bitrate_kbps, 64);
    }

    #[test]
    fn source_auto_prompt_override_kept_and_unknown_dropped() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            source_auto_prompt: Some(vec![
                SourceAutoPromptEntry {
                    source_id: "youtube".into(),
                    auto_prompt: true,
                },
                SourceAutoPromptEntry {
                    source_id: "zoom".into(),
                    auto_prompt: true,
                },
                SourceAutoPromptEntry {
                    source_id: "unknown".into(),
                    auto_prompt: true,
                },
            ]),
            ..Default::default()
        });
        assert_eq!(settings.source_auto_prompt.len(), 2);
        assert!(resolve_auto_prompt(&settings, "youtube"));
        assert!(resolve_auto_prompt(&settings, "zoom"));
        assert!(!resolve_auto_prompt(&settings, "unknown"));
    }

    #[test]
    fn patch_keeps_valid_custom_sources_and_drops_empty_entries() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            custom_sources: Some(vec![
                CustomSourceEntry {
                    id: "zoom".into(),
                    label: " Zoom ".into(),
                    title_patterns: vec!["Zoom Meeting".into(), "".into(), " zoom meeting ".into()],
                    auto_prompt: true,
                },
                CustomSourceEntry {
                    id: "empty".into(),
                    label: " ".into(),
                    title_patterns: vec!["".into()],
                    auto_prompt: true,
                },
            ]),
            ..Default::default()
        });

        assert_eq!(
            settings.custom_sources,
            vec![CustomSourceEntry {
                id: "custom-zoom".into(),
                label: "Zoom".into(),
                title_patterns: vec!["Zoom Meeting".into()],
                auto_prompt: true,
            }]
        );
        assert!(resolve_auto_prompt(&settings, "zoom"));
    }

    #[test]
    fn dictionary_patch_normalizes_entries_without_reordering_them() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            dictionary: Some(vec![
                DictionaryEntry {
                    id: "wake".into(),
                    term: " WakeNote ".into(),
                    aliases: vec!["wake note".into(), "Wake Note".into(), "WakeNote".into()],
                    enabled: true,
                },
                DictionaryEntry {
                    id: "empty".into(),
                    term: "  ".into(),
                    aliases: vec!["ignored".into()],
                    enabled: true,
                },
                DictionaryEntry {
                    id: "qwen".into(),
                    term: "Qwen3-ASR".into(),
                    aliases: vec![" qwen 3 asr ".into(), "".into()],
                    enabled: false,
                },
            ]),
            ..Default::default()
        });

        assert_eq!(
            settings.dictionary,
            vec![
                DictionaryEntry {
                    id: "wake".into(),
                    term: "WakeNote".into(),
                    aliases: vec!["wake note".into()],
                    enabled: true,
                },
                DictionaryEntry {
                    id: "qwen".into(),
                    term: "Qwen3-ASR".into(),
                    aliases: vec!["qwen 3 asr".into()],
                    enabled: false,
                },
            ]
        );
    }

    #[test]
    fn resolve_auto_prompt_uses_source_defaults() {
        let settings = AppSettings::default();
        assert!(resolve_auto_prompt(&settings, "meet"));
        assert!(resolve_auto_prompt(&settings, "youtube"));
        assert!(!resolve_auto_prompt(&settings, "unknown"));
    }

    #[test]
    fn legacy_settings_without_new_fields_deserialize() {
        let json = r##"{
            "recording_enabled": true, "transcription_enabled": true,
            "transcription_language": "ko", "suppress_low_confidence_transcripts": true,
            "pause_all": false, "selected_microphone": "default",
            "selected_microphone_label": "System Default", "save_root": "~/Documents/WakeNote",
            "save_root_confirmed": false, "audio_format": "m4a", "threshold_dbfs": -42.0,
            "calibration_completed": false, "attack_ms": 300, "release_ms": 1000,
            "pre_roll_ms": 600, "post_roll_ms": 300, "min_chunk_ms": 600, "max_chunk_ms": 120000,
            "selected_model": "whisper-medium",
            "model_directory": "~/Library/Application Support/WakeNote/models",
            "vad_enabled": false, "launch_at_login": false, "start_live_input_on_launch": true,
            "input_monitoring_enabled": false,
            "show_dock_icon": true, "show_tray_icon": true, "show_floating_overlay": true,
            "floating_overlay_position": "top", "theme_mode": "dark", "theme_primary_color": "#000",
            "mic_input_volume_percent": 175, "subtitle_min_width_px": 1200
        }"##;
        let settings: AppSettings =
            serde_json::from_str(json).expect("legacy settings deserialize");
        assert!(settings.permission_onboarding_seen);
        assert_eq!(settings.audio_bitrate_kbps, 96);
        assert_eq!(settings.lead_in_padding_ms, 200);
        assert!(!settings.system_audio_enabled);
        assert_eq!(settings.interface_density, InterfaceDensity::Comfortable);
        assert_eq!(settings.app_language, AppLanguage::System);
        assert!(!settings.diagnostic_logging_enabled);
        assert!(!settings.discard_transcript_audio);
        assert!(!settings.show_menu_bar_level);
        assert!(settings.show_menu_bar_level_unit);
        assert!(!settings.menu_bar_level_colored);
        assert!(!settings.auto_transcript_input_trailing_space);
        assert!(!settings.auto_transcript_input_final_only);
        assert!(!settings.dictation_enabled);
        assert_eq!(settings.dictation_shortcut, "ctrl+shift");
        assert_eq!(settings.dictation_language, TranscriptionLanguage::Auto);
        assert_eq!(
            settings.dictation_start_sound,
            DictationCueSound::Alternative
        );
        assert_eq!(
            settings.dictation_stop_sound,
            DictationCueSound::Alternative
        );
        assert_eq!(settings.dictation_end_sound, DictationCueSound::Alternative);
        assert_eq!(settings.dictation_cue_volume, DictationCueVolume::Medium);
        assert_eq!(
            settings.dictation_bubble_position,
            DictationBubblePosition::TopCenter
        );
        assert_eq!(settings.dictation_model, "");
        assert_eq!(settings.meeting_model, "");
        assert!(settings.dictation_copy_to_clipboard);
        assert!(!settings.dictation_remove_trailing_space);
        assert!(settings.source_auto_prompt.is_empty());
        assert!(settings.custom_sources.is_empty());
        assert!(settings.dictionary_enabled);
        assert!(settings.dictionary.is_empty());
        assert_eq!(settings.openrouter_model, OPENROUTER_DEFAULT_MODEL_ID);
        assert_eq!(settings.llm_max_iterations, 3);
        assert_eq!(
            settings.llm_summary_prompt_template,
            default_llm_summary_prompt_template()
        );
        assert_eq!(
            settings.llm_report_prompt_template,
            default_llm_report_prompt_template()
        );
        assert_eq!(settings.floating_overlay_font_size_px, 24);
        assert_eq!(settings.floating_overlay_text_color, "#ffffff");
        assert_eq!(settings.floating_overlay_background_color, "#000000");
        assert_eq!(settings.floating_overlay_background_opacity, 82);
        assert_eq!(settings.subtitle_duration_seconds, 5);
        assert_eq!(settings.subtitle_animation, SubtitleAnimation::Fade);
        assert_eq!(settings.subtitle_padding_horizontal_px, 18);
        assert_eq!(settings.subtitle_padding_vertical_px, 14);
        assert_eq!(settings.subtitle_border_width_px, 1);
        assert_eq!(settings.subtitle_border_color, "#ffffff");
        assert_eq!(settings.subtitle_border_radius_px, 8);
        assert_eq!(settings.subtitle_max_width_px, 720);
        assert_eq!(settings.subtitle_min_height_px, 58);
        assert_eq!(settings.subtitle_max_height_px, 1_000);
        assert_eq!(settings.subtitle_source_mode, SubtitleSourceMode::Both);
        assert!(!settings.transcription_options.streaming_enabled);
        assert_eq!(
            settings.transcription_options.fallback_model_id.as_deref(),
            Some(TINY_ASR_MODEL_ID)
        );

        let resaved = serde_json::to_value(&settings).expect("resave settings");
        assert!(resaved.get("mic_input_volume_percent").is_none());
        assert!(resaved.get("subtitle_min_width_px").is_none());
        assert_eq!(resaved["subtitle_max_width_px"], serde_json::json!(720));
        assert_eq!(resaved["subtitle_source_mode"], serde_json::json!("both"));
    }

    #[test]
    fn patch_normalizes_solid_overlay_styles_and_clamps_opacity() {
        let mut settings = AppSettings::default();
        settings.apply_patch(SettingsPatch {
            floating_overlay_font_size_px: Some(4),
            floating_overlay_text_color: Some("#f8fafc".into()),
            floating_overlay_background_color: Some("#123456".into()),
            floating_overlay_background_opacity: Some(128),
            subtitle_duration_seconds: Some(0),
            subtitle_animation: Some(SubtitleAnimation::Dissolve),
            dictation_bubble_background_color: Some("#ffffff".into()),
            dictation_bubble_background_opacity: Some(100),
            ..Default::default()
        });

        assert_eq!(settings.floating_overlay_font_size_px, 10);
        assert_eq!(settings.floating_overlay_text_color, "#f8fafc");
        assert_eq!(settings.floating_overlay_background_color, "#000000");
        assert_eq!(settings.floating_overlay_background_opacity, 100);
        assert_eq!(settings.subtitle_duration_seconds, 1);
        assert_eq!(settings.subtitle_animation, SubtitleAnimation::Dissolve);
        assert_eq!(settings.dictation_bubble_background_color, "#ffffff");
        assert_eq!(settings.dictation_bubble_background_opacity, 100);

        settings.apply_patch(SettingsPatch {
            floating_overlay_background_color: Some("#ffffff".into()),
            floating_overlay_background_opacity: Some(0),
            subtitle_duration_seconds: Some(99),
            subtitle_animation: Some(SubtitleAnimation::Instant),
            dictation_bubble_background_color: Some("#FFFFFF".into()),
            dictation_bubble_background_opacity: Some(0),
            ..Default::default()
        });

        assert_eq!(settings.floating_overlay_background_color, "#ffffff");
        assert_eq!(settings.floating_overlay_background_opacity, 0);
        assert_eq!(settings.subtitle_duration_seconds, 10);
        assert_eq!(settings.subtitle_animation, SubtitleAnimation::Instant);
        assert_eq!(settings.dictation_bubble_background_color, "#000000");
        assert_eq!(settings.dictation_bubble_background_opacity, 0);
    }

    #[test]
    fn subtitle_layout_defaults_and_patch_values_share_one_normalized_style() {
        let mut settings = AppSettings::default();
        assert_eq!(settings.subtitle_padding_horizontal_px, 18);
        assert_eq!(settings.subtitle_padding_vertical_px, 14);
        assert_eq!(settings.subtitle_border_width_px, 1);
        assert_eq!(settings.subtitle_border_color, "#ffffff");
        assert_eq!(settings.subtitle_border_radius_px, 8);
        assert_eq!(settings.subtitle_max_width_px, 720);
        assert_eq!(settings.subtitle_min_height_px, 58);
        assert_eq!(settings.subtitle_max_height_px, 1_000);

        settings.apply_patch(SettingsPatch {
            subtitle_padding_horizontal_px: Some(99),
            subtitle_padding_vertical_px: Some(65),
            subtitle_border_width_px: Some(12),
            subtitle_border_color: Some("#12AbEf".into()),
            subtitle_border_radius_px: Some(99),
            subtitle_max_width_px: Some(480),
            subtitle_min_height_px: Some(900),
            subtitle_max_height_px: Some(320),
            ..Default::default()
        });

        assert_eq!(settings.subtitle_padding_horizontal_px, 64);
        assert_eq!(settings.subtitle_padding_vertical_px, 64);
        assert_eq!(settings.subtitle_border_width_px, 8);
        assert_eq!(settings.subtitle_border_color, "#12abef");
        assert_eq!(settings.subtitle_border_radius_px, 48);
        assert_eq!(settings.subtitle_max_width_px, 480);
        assert_eq!(settings.subtitle_min_height_px, 320);
        assert_eq!(settings.subtitle_max_height_px, 900);

        let style = settings.floating_overlay_caption_style();
        assert_eq!(style.padding_horizontal_px, 64);
        assert_eq!(style.padding_vertical_px, 64);
        assert_eq!(style.border_width_px, 8);
        assert_eq!(style.border_color, "#12abef");
        assert_eq!(style.border_radius_px, 48);
        assert_eq!(style.max_width_px, 480);
        assert_eq!(style.min_height_px, 320);
        assert_eq!(style.max_height_px, 900);

        settings.apply_patch(SettingsPatch {
            subtitle_border_color: Some("not-a-color".into()),
            ..Default::default()
        });
        assert_eq!(settings.subtitle_border_color, "#ffffff");
    }

    #[test]
    fn bubble_box_and_outline_keep_the_old_look_until_changed() {
        let mut settings = AppSettings::default();
        let style = settings.dictation_overlay_style();
        assert_eq!(style.background_style, OverlayBackgroundStyle::Translucent);
        assert_eq!(style.text_outline_width_px, 0);

        settings.apply_patch(SettingsPatch {
            dictation_bubble_background_style: Some(OverlayBackgroundStyle::Opaque),
            dictation_bubble_text_outline_width_px: Some(99),
            dictation_bubble_text_outline_color: Some("#12AbEf".into()),
            ..Default::default()
        });
        let style = settings.dictation_overlay_style();
        assert_eq!(style.background_style, OverlayBackgroundStyle::Opaque);
        assert_eq!(style.text_outline_width_px, 2);
        assert_eq!(style.text_outline_color, "#12abef");
        // The subtitles keep a style of their own.
        assert_eq!(
            settings.subtitle_background_style,
            OverlayBackgroundStyle::Translucent
        );
    }

    #[test]
    fn subtitle_box_and_outline_keep_the_old_look_until_changed() {
        let mut settings = AppSettings::default();
        let style = settings.floating_overlay_caption_style();
        assert_eq!(style.background_style, OverlayBackgroundStyle::Translucent);
        assert_eq!(style.text_outline_width_px, 0);

        settings.apply_patch(SettingsPatch {
            subtitle_background_style: Some(OverlayBackgroundStyle::Glass),
            subtitle_text_outline_width_px: Some(99),
            subtitle_text_outline_color: Some("#12AbEf".into()),
            ..Default::default()
        });
        let style = settings.floating_overlay_caption_style();
        assert_eq!(style.background_style, OverlayBackgroundStyle::Glass);
        assert_eq!(style.text_outline_width_px, 6);
        assert_eq!(style.text_outline_color, "#12abef");
        assert_eq!(style.background_opacity, 82);
        assert_eq!(
            serde_json::to_value(&style).expect("style")["background_style"],
            "glass"
        );

        settings.apply_patch(SettingsPatch {
            subtitle_text_outline_color: Some("not-a-color".into()),
            ..Default::default()
        });
        assert_eq!(settings.subtitle_text_outline_color, "#000000");
    }

    #[test]
    fn subtitle_source_mode_gates_live_and_dictation_behind_master_switch() {
        assert_eq!(
            AppSettings::default().subtitle_source_mode,
            SubtitleSourceMode::Both
        );

        for (show_floating_overlay, subtitle_source_mode, live, dictation) in [
            (false, SubtitleSourceMode::Both, false, false),
            (true, SubtitleSourceMode::Both, true, true),
            (true, SubtitleSourceMode::LiveTranscription, true, false),
            (true, SubtitleSourceMode::Dictation, false, true),
        ] {
            let settings = AppSettings {
                show_floating_overlay,
                subtitle_source_mode,
                ..AppSettings::default()
            };
            let case = format!("overlay {show_floating_overlay}, mode {subtitle_source_mode:?}");
            assert_eq!(settings.live_subtitles_enabled(), live, "{case}");
            assert_eq!(settings.dictation_subtitles_enabled(), dictation, "{case}");
        }
    }
}
