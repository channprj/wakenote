use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::audio_codec;
use crate::settings::{
    AppSettings, AudioFormat, CaptureMicrophoneEntry, MicrophoneSlot, clamp_audio_bitrate_kbps,
};
use crate::storage::{OutputTarget, next_available_output};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TranscriptionStatus {
    NotRequested,
    Queued,
    Completed,
    Failed,
    Cancelled,
}

/// Which audio source a chunk came from. `Microphone` is the default so chunk
/// metadata written before this field existed deserializes unchanged.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ChunkSource {
    #[default]
    Microphone,
    System,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChunkMetadata {
    pub model_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requested_model_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effective_model_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_from_model_id: Option<String>,
    pub device_id: String,
    pub device_name: String,
    pub sample_rate: u32,
    pub threshold_dbfs: f32,
    #[serde(default)]
    pub attack_ms: u64,
    #[serde(default)]
    pub release_ms: u64,
    #[serde(default)]
    pub pre_roll_ms: u64,
    #[serde(default)]
    pub lead_in_padding_ms: u64,
    #[serde(default)]
    pub post_roll_ms: u64,
    #[serde(default)]
    pub min_chunk_ms: u64,
    #[serde(default)]
    pub max_chunk_ms: u64,
    pub started_at: DateTime<Utc>,
    pub ended_at: DateTime<Utc>,
    pub duration_ms: i64,
    pub transcription_status: TranscriptionStatus,
    pub app_version: String,
    pub used_fallback_device: bool,
    #[serde(default)]
    pub live_capture_chunk_id: Option<u64>,
    #[serde(default)]
    pub source: ChunkSource,
    #[serde(default)]
    pub source_label: Option<String>,
    #[serde(default)]
    pub microphone_slot: Option<MicrophoneSlot>,
    #[serde(default)]
    pub microphone_inputs: Vec<CaptureMicrophoneEntry>,
    /// Wall-clock time transcription last ran for this chunk (success or failure).
    /// Recorded for debugging clock/latency issues and is absent until the chunk
    /// has been transcribed; `#[serde(default)]` keeps older sidecars loading.
    #[serde(default)]
    pub transcribed_at: Option<DateTime<Utc>>,
    /// The archival transcript. This duplicates the human-readable `.txt`
    /// sidecar intentionally so each JSON record remains self-contained.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transcript_text: Option<String>,
    /// Dictionary-corrected speech before automatic editing. Local archive only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original_transcript_text: Option<String>,
    /// What a dictation typed, when that is not what was said.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub typed: Option<TypedDictation>,
}

/// The result of rewriting a dictation, with the names of the output mode and
/// of the language it was translated into.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TypedDictation {
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

impl ChunkMetadata {
    /// Shared by archival JSON and the live webhook snapshot.
    pub fn json_bytes(&self) -> Result<Vec<u8>, serde_json::Error> {
        serde_json::to_vec_pretty(self)
    }

    pub fn complete_transcription(
        &mut self,
        transcript: &str,
        requested_model_id: &str,
        effective_model_id: &str,
        fallback_from_model_id: Option<&str>,
        transcribed_at: DateTime<Utc>,
    ) {
        self.transcription_status = TranscriptionStatus::Completed;
        self.transcript_text = Some(transcript.to_string());
        self.original_transcript_text = None;
        self.typed = None;
        self.transcribed_at = Some(transcribed_at);
        self.requested_model_id = Some(requested_model_id.to_string());
        self.effective_model_id = Some(effective_model_id.to_string());
        self.fallback_from_model_id = fallback_from_model_id.map(str::to_string);
    }
}

#[derive(Debug)]
pub struct RecordingRequest<'a> {
    pub save_root: &'a Path,
    pub settings: &'a AppSettings,
    pub samples: &'a [f32],
    pub sample_rate: u32,
    pub started_at: DateTime<Utc>,
    pub ended_at: DateTime<Utc>,
    pub device_id: &'a str,
    pub device_name: &'a str,
    pub used_fallback_device: bool,
    pub transcription_enabled: bool,
    pub app_version: &'a str,
    pub live_capture_chunk_id: Option<u64>,
    pub source: ChunkSource,
    pub source_label: Option<&'a str>,
    pub microphone_inputs: Option<&'a [CaptureMicrophoneEntry]>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RecordedChunk {
    /// Present only for fresh capture. Never hydrate this from archival files.
    pub metadata: Option<Arc<ChunkMetadata>>,
    pub audio_path: std::path::PathBuf,
    pub metadata_path: std::path::PathBuf,
    pub transcript_path: std::path::PathBuf,
    pub error_path: std::path::PathBuf,
}

impl RecordedChunk {
    pub fn from_audio_path(audio_path: impl Into<std::path::PathBuf>) -> Self {
        let audio_path = audio_path.into();
        Self {
            metadata: None,
            metadata_path: audio_path.with_extension("json"),
            transcript_path: audio_path.with_extension("txt"),
            error_path: audio_path.with_extension("error.txt"),
            audio_path,
        }
    }
}

#[derive(Debug, Error)]
pub enum RecorderError {
    #[error("transcript text is empty")]
    EmptyTranscript,
    #[error("m4a encoding requires the native macOS encoder bridge")]
    M4aRequiresNativeBridge,
    #[error("m4a encoder failed: {0}")]
    M4aEncoder(String),
    #[error("native mp3 encoder failed: {0}")]
    Mp3Encoder(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("wav error: {0}")]
    Wav(#[from] hound::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

pub struct Recorder;

impl Recorder {
    pub fn write_chunk(request: RecordingRequest<'_>) -> Result<RecordedChunk, RecorderError> {
        let target = next_available_output(
            request.save_root,
            request.started_at,
            request.settings.audio_format,
            request.source_label,
        )?;
        let audio_samples = samples_with_lead_in_padding(
            request.samples,
            request.sample_rate,
            request.settings.lead_in_padding_ms,
        );

        match request.settings.audio_format {
            AudioFormat::Wav => {
                write_wav(&target.audio_path, &audio_samples, request.sample_rate)?;
            }
            AudioFormat::Mp3 => {
                write_mp3(
                    &target.audio_path,
                    &audio_samples,
                    request.sample_rate,
                    request.settings.audio_bitrate_kbps,
                )?;
            }
            AudioFormat::M4a => {
                write_m4a(
                    &target.audio_path,
                    &audio_samples,
                    request.sample_rate,
                    request.settings.audio_bitrate_kbps,
                )?;
            }
        }

        let microphone_inputs = request
            .microphone_inputs
            .map(<[CaptureMicrophoneEntry]>::to_vec)
            .unwrap_or_else(|| {
                if request.source == ChunkSource::Microphone
                    && matches!(request.source_label, Some("mic-merged" | "mic-priority"))
                {
                    request.settings.capture_microphones.clone()
                } else {
                    Vec::new()
                }
            });
        let metadata = ChunkMetadata {
            model_id: request.settings.selected_model.clone(),
            requested_model_id: None,
            effective_model_id: None,
            fallback_from_model_id: None,
            device_id: request.device_id.to_string(),
            device_name: request.device_name.to_string(),
            sample_rate: request.sample_rate,
            threshold_dbfs: request.settings.threshold_dbfs,
            attack_ms: request.settings.attack_ms,
            release_ms: request.settings.release_ms,
            pre_roll_ms: request.settings.pre_roll_ms,
            lead_in_padding_ms: request.settings.lead_in_padding_ms,
            post_roll_ms: request.settings.post_roll_ms,
            min_chunk_ms: request.settings.min_chunk_ms,
            max_chunk_ms: request.settings.max_chunk_ms,
            started_at: request.started_at,
            ended_at: request.ended_at,
            duration_ms: (request.ended_at - request.started_at).num_milliseconds(),
            transcription_status: if request.transcription_enabled {
                TranscriptionStatus::Queued
            } else {
                TranscriptionStatus::NotRequested
            },
            app_version: request.app_version.to_string(),
            used_fallback_device: request.used_fallback_device,
            live_capture_chunk_id: request.live_capture_chunk_id,
            source: request.source,
            source_label: request.source_label.map(str::to_string),
            microphone_slot: microphone_slot_from_source_label(
                request.source,
                request.source_label,
            ),
            microphone_inputs,
            transcribed_at: None,
            transcript_text: None,
            original_transcript_text: None,
            typed: None,
        };
        if let Err(error) = write_metadata(&target.metadata_path, &metadata) {
            if metadata.live_capture_chunk_id.is_none() {
                return Err(error);
            }
            crate::debug_log::error(
                "[capture] metadata_write_failed; continuing with in-memory live metadata",
            );
        }

        let mut chunk = recorded_chunk(target);
        chunk.metadata = Some(Arc::new(metadata));
        Ok(chunk)
    }
}

pub fn microphone_output_label(slot: MicrophoneSlot, device_label: &str) -> String {
    format!("mic-{}-{device_label}", slot.as_str())
}

fn microphone_slot_from_source_label(
    source: ChunkSource,
    source_label: Option<&str>,
) -> Option<MicrophoneSlot> {
    if source != ChunkSource::Microphone {
        return None;
    }
    let label = source_label?.to_ascii_lowercase();
    if label == "mic-primary" || label.starts_with("mic-primary-") {
        Some(MicrophoneSlot::Primary)
    } else if label == "mic-secondary" || label.starts_with("mic-secondary-") {
        Some(MicrophoneSlot::Secondary)
    } else {
        None
    }
}

pub struct TranscriptionSidecar;

impl TranscriptionSidecar {
    pub fn write_success(chunk: &RecordedChunk, transcript: &str) -> Result<(), RecorderError> {
        if transcript.trim().is_empty() {
            return Err(RecorderError::EmptyTranscript);
        }
        write_text_sidecar(&chunk.transcript_path, transcript)?;
        if chunk.error_path.exists() {
            fs::remove_file(&chunk.error_path)?;
        }
        update_metadata_status_if_present(
            &chunk.metadata_path,
            TranscriptionStatus::Completed,
            Some(transcript),
        )
    }

    pub fn write_success_with_provenance(
        chunk: &RecordedChunk,
        transcript: &str,
        requested_model_id: &str,
        effective_model_id: &str,
        fallback_from_model_id: Option<&str>,
        original_transcript: Option<String>,
    ) -> Result<(), RecorderError> {
        if transcript.trim().is_empty() {
            return Err(RecorderError::EmptyTranscript);
        }
        write_text_sidecar(&chunk.transcript_path, transcript)?;
        remove_file_if_present(&chunk.error_path)?;
        if !chunk.metadata_path.exists() {
            return Ok(());
        }
        let mut metadata: ChunkMetadata = serde_json::from_slice(&fs::read(&chunk.metadata_path)?)?;
        metadata.complete_transcription(
            transcript,
            requested_model_id,
            effective_model_id,
            fallback_from_model_id,
            Utc::now(),
        );
        metadata.original_transcript_text = original_transcript;
        write_metadata(&chunk.metadata_path, &metadata)
    }

    /// Keeps what was typed beside the spoken words of a finished transcription.
    pub fn write_typed(chunk: &RecordedChunk, typed: TypedDictation) -> Result<(), RecorderError> {
        if !chunk.metadata_path.exists() {
            return Ok(());
        }
        let mut metadata: ChunkMetadata = serde_json::from_slice(&fs::read(&chunk.metadata_path)?)?;
        metadata.typed = Some(typed);
        write_metadata(&chunk.metadata_path, &metadata)
    }

    pub fn write_error(chunk: &RecordedChunk, error: &str) -> Result<(), RecorderError> {
        write_text_sidecar(&chunk.error_path, error)?;
        if chunk.transcript_path.exists() {
            fs::remove_file(&chunk.transcript_path)?;
        }
        update_metadata_status_if_present(&chunk.metadata_path, TranscriptionStatus::Failed, None)
    }

    pub fn reset_for_regenerate(chunk: &RecordedChunk) -> Result<(), RecorderError> {
        remove_file_if_present(&chunk.transcript_path)?;
        remove_file_if_present(&chunk.error_path)?;
        update_metadata_status_if_present(&chunk.metadata_path, TranscriptionStatus::Queued, None)
    }

    pub fn discard_cancelled_output(chunk: &RecordedChunk) -> Result<(), RecorderError> {
        remove_file_if_present(&chunk.transcript_path)?;
        remove_file_if_present(&chunk.error_path)?;
        update_metadata_status_if_present(
            &chunk.metadata_path,
            TranscriptionStatus::Cancelled,
            None,
        )
    }

    /// Deletes a clip's audio, but only once its transcript is on disk.
    /// Returns whether the audio was removed.
    pub fn discard_audio(chunk: &RecordedChunk) -> Result<bool, RecorderError> {
        // Windows FlushFileBuffers needs a handle opened for writing.
        let Ok(transcript) = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(&chunk.transcript_path)
        else {
            return Ok(false);
        };
        if transcript.metadata()?.len() <= 1 {
            return Ok(false);
        }
        // The transcript must survive a power loss before its only source goes.
        transcript.sync_all()?;
        remove_file_if_present(&chunk.audio_path)?;
        Ok(true)
    }

    pub fn mark_not_requested(chunk: &RecordedChunk) -> Result<(), RecorderError> {
        remove_file_if_present(&chunk.transcript_path)?;
        remove_file_if_present(&chunk.error_path)?;
        update_metadata_status_if_present(
            &chunk.metadata_path,
            TranscriptionStatus::NotRequested,
            None,
        )
    }
}

fn recorded_chunk(target: OutputTarget) -> RecordedChunk {
    RecordedChunk {
        metadata: None,
        audio_path: target.audio_path,
        metadata_path: target.metadata_path,
        transcript_path: target.transcript_path,
        error_path: target.error_path,
    }
}

fn samples_with_lead_in_padding(samples: &[f32], sample_rate: u32, padding_ms: u64) -> Vec<f32> {
    let padding_count = sample_count_for_duration_ms(sample_rate, padding_ms);
    if padding_count == 0 {
        return samples.to_vec();
    }

    let mut padded = Vec::with_capacity(padding_count.saturating_add(samples.len()));
    padded.resize(padding_count, 0.0);
    padded.extend_from_slice(samples);
    padded
}

fn sample_count_for_duration_ms(sample_rate: u32, duration_ms: u64) -> usize {
    if sample_rate == 0 || duration_ms == 0 {
        return 0;
    }
    ((sample_rate as u128 * duration_ms as u128) / 1_000) as usize
}

fn write_wav(path: &Path, samples: &[f32], sample_rate: u32) -> Result<(), RecorderError> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec)?;
    for sample in samples {
        let clamped = sample.clamp(-1.0, 1.0);
        writer.write_sample((clamped * i16::MAX as f32) as i16)?;
    }
    writer.finalize()?;
    Ok(())
}

fn write_m4a(
    path: &Path,
    samples: &[f32],
    sample_rate: u32,
    bitrate_kbps: u32,
) -> Result<(), RecorderError> {
    let temp_wav_path = path.with_extension("encoding.wav");
    write_wav(&temp_wav_path, samples, sample_rate)?;
    let result = encode_wav_to_m4a(&temp_wav_path, path, bitrate_kbps);
    let _ = fs::remove_file(&temp_wav_path);
    result
}

/// Encode a finalized PCM WAV file with the same AAC/M4A settings used
/// by ordinary transcript recordings.
pub fn encode_wav_to_m4a(
    source_path: &Path,
    destination_path: &Path,
    bitrate_kbps: u32,
) -> Result<(), RecorderError> {
    audio_codec::encode_wav_to_m4a(
        source_path,
        destination_path,
        clamp_audio_bitrate_kbps(bitrate_kbps),
    )
    .map_err(RecorderError::M4aEncoder)
}

fn write_mp3(
    path: &Path,
    samples: &[f32],
    sample_rate: u32,
    bitrate_kbps: u32,
) -> Result<(), RecorderError> {
    let temp_wav_path = path.with_extension("encoding.wav");
    write_wav(&temp_wav_path, samples, sample_rate)?;
    let bitrate_arg = format!("{}k", clamp_audio_bitrate_kbps(bitrate_kbps));
    let output = audio_codec::ffmpeg_command()
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(&temp_wav_path)
        .args(["-acodec", "libmp3lame", "-b:a"])
        .arg(&bitrate_arg)
        .args(["-ac", "1"])
        .arg(path)
        .output()?;

    let _ = fs::remove_file(&temp_wav_path);
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(RecorderError::Mp3Encoder(if message.is_empty() {
            format!("ffmpeg exited with status {}", output.status)
        } else {
            message
        }));
    }

    Ok(())
}

fn write_metadata(path: &Path, metadata: &ChunkMetadata) -> Result<(), RecorderError> {
    let bytes = metadata.json_bytes()?;
    fs::write(path, bytes)?;
    Ok(())
}

fn write_text_sidecar(path: &Path, text: &str) -> Result<(), RecorderError> {
    let mut file = fs::File::create(path)?;
    writeln!(file, "{text}")?;
    Ok(())
}

fn remove_file_if_present(path: &Path) -> Result<(), RecorderError> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}

fn update_metadata_status(
    path: &Path,
    status: TranscriptionStatus,
    transcript: Option<&str>,
) -> Result<(), RecorderError> {
    let mut metadata: ChunkMetadata = serde_json::from_slice(&fs::read(path)?)?;
    // Stamp when transcription actually ran (success or failure); clear it when a
    // chunk is requeued so a regenerated transcript gets a fresh timestamp.
    metadata.transcribed_at = match status {
        TranscriptionStatus::Completed | TranscriptionStatus::Failed => Some(Utc::now()),
        TranscriptionStatus::Queued
        | TranscriptionStatus::NotRequested
        | TranscriptionStatus::Cancelled => None,
    };
    metadata.transcription_status = status;
    metadata.transcript_text = transcript.map(str::to_string);
    metadata.original_transcript_text = None;
    metadata.typed = None;
    if matches!(
        metadata.transcription_status,
        TranscriptionStatus::Queued
            | TranscriptionStatus::NotRequested
            | TranscriptionStatus::Cancelled
    ) {
        metadata.requested_model_id = None;
        metadata.effective_model_id = None;
        metadata.fallback_from_model_id = None;
    }
    write_metadata(path, &metadata)
}

fn update_metadata_status_if_present(
    path: &Path,
    status: TranscriptionStatus,
    transcript: Option<&str>,
) -> Result<(), RecorderError> {
    if path.exists() {
        update_metadata_status(path, status, transcript)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    fn sample_metadata(source: ChunkSource, source_label: Option<String>) -> ChunkMetadata {
        let now = Utc::now();
        ChunkMetadata {
            model_id: "whisper-medium".into(),
            requested_model_id: None,
            effective_model_id: None,
            fallback_from_model_id: None,
            device_id: "default".into(),
            device_name: "System Default".into(),
            sample_rate: 16_000,
            threshold_dbfs: -42.0,
            attack_ms: 100,
            release_ms: 1_000,
            pre_roll_ms: 1_000,
            lead_in_padding_ms: 300,
            post_roll_ms: 300,
            min_chunk_ms: 600,
            max_chunk_ms: 120_000,
            started_at: now,
            ended_at: now,
            duration_ms: 0,
            transcription_status: TranscriptionStatus::Queued,
            app_version: "0.0.0".into(),
            used_fallback_device: false,
            live_capture_chunk_id: Some(1),
            source,
            source_label,
            microphone_slot: None,
            microphone_inputs: Vec::new(),
            transcribed_at: None,
            transcript_text: None,
            original_transcript_text: None,
            typed: None,
        }
    }

    #[test]
    fn chunk_source_serializes_snake_case() {
        assert_eq!(
            serde_json::to_string(&ChunkSource::System).unwrap(),
            "\"system\""
        );
        assert_eq!(ChunkSource::default(), ChunkSource::Microphone);
    }

    #[test]
    fn metadata_round_trips_source_and_capture_timing_options() {
        let mut meta = sample_metadata(ChunkSource::System, Some("meet".into()));
        meta.post_roll_ms = 600;
        let json = serde_json::to_string(&meta).unwrap();
        let back: ChunkMetadata = serde_json::from_str(&json).unwrap();

        assert_eq!(back.source, ChunkSource::System);
        assert_eq!(back.source_label.as_deref(), Some("meet"));
        assert_eq!(back.attack_ms, 100);
        assert_eq!(back.pre_roll_ms, 1_000);
        assert_eq!(back.lead_in_padding_ms, 300);
        assert_eq!(back.post_roll_ms, 600);
        assert_eq!(back.max_chunk_ms, 120_000);
    }

    #[test]
    fn legacy_metadata_without_source_defaults_to_microphone() {
        // Sidecar JSON written before source/source_label existed.
        let json = r#"{
            "model_id": "whisper-medium", "device_id": "default",
            "device_name": "System Default", "sample_rate": 16000,
            "threshold_dbfs": -42.0,
            "started_at": "2026-06-09T01:02:03Z", "ended_at": "2026-06-09T01:02:04Z",
            "duration_ms": 1000, "transcription_status": "completed",
            "app_version": "0.1.0", "used_fallback_device": false
        }"#;
        let meta: ChunkMetadata = serde_json::from_str(json).unwrap();
        assert_eq!(meta.source, ChunkSource::Microphone);
        assert_eq!(meta.source_label, None);
        assert_eq!(meta.live_capture_chunk_id, None);
        assert_eq!(meta.attack_ms, 0);
        assert_eq!(meta.lead_in_padding_ms, 0);
        assert_eq!(meta.transcribed_at, None);
        assert_eq!(meta.transcript_text, None);
    }

    fn seeded_chunk(tmp: &tempfile::TempDir, status: TranscriptionStatus) -> RecordedChunk {
        let chunk = RecordedChunk::from_audio_path(tmp.path().join("010203.wav"));
        let mut meta = sample_metadata(ChunkSource::Microphone, None);
        meta.transcription_status = status;
        write_metadata(&chunk.metadata_path, &meta).expect("seed metadata");
        chunk
    }

    #[test]
    fn write_success_stamps_transcribed_at_and_marks_completed() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let chunk = seeded_chunk(&tmp, TranscriptionStatus::Queued);

        let before = Utc::now();
        TranscriptionSidecar::write_success(&chunk, "hello").expect("write success");
        let after = Utc::now();

        let stored: ChunkMetadata =
            serde_json::from_slice(&fs::read(&chunk.metadata_path).unwrap()).unwrap();
        assert_eq!(stored.transcription_status, TranscriptionStatus::Completed);
        assert_eq!(stored.transcript_text.as_deref(), Some("hello"));
        let transcribed_at = stored.transcribed_at.expect("transcribed_at recorded");
        assert!(transcribed_at >= before && transcribed_at <= after);
    }

    #[test]
    fn write_success_persists_requested_and_effective_model_provenance() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let chunk = seeded_chunk(&tmp, TranscriptionStatus::Queued);
        TranscriptionSidecar::write_success_with_provenance(
            &chunk,
            "fallback transcript",
            "openai-gpt-transcribe",
            "whisper-medium",
            Some("openai-gpt-transcribe"),
            None,
        )
        .expect("write fallback success");

        let stored: ChunkMetadata =
            serde_json::from_slice(&std::fs::read(&chunk.metadata_path).expect("metadata"))
                .expect("metadata json");
        assert_eq!(
            stored.requested_model_id.as_deref(),
            Some("openai-gpt-transcribe")
        );
        assert_eq!(stored.effective_model_id.as_deref(), Some("whisper-medium"));
        assert_eq!(
            stored.fallback_from_model_id.as_deref(),
            Some("openai-gpt-transcribe")
        );
    }

    #[test]
    fn write_success_rejects_whitespace_without_creating_transcript() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let chunk = seeded_chunk(&tmp, TranscriptionStatus::Queued);

        let error =
            TranscriptionSidecar::write_success(&chunk, " \n\t").expect_err("empty transcript");

        assert!(error.to_string().contains("empty"));
        assert!(!chunk.transcript_path.exists());
        let stored: ChunkMetadata =
            serde_json::from_slice(&fs::read(&chunk.metadata_path).unwrap()).unwrap();
        assert_eq!(stored.transcription_status, TranscriptionStatus::Queued);
        assert_eq!(stored.transcript_text, None);
    }

    #[test]
    fn write_error_stamps_transcribed_at_and_marks_failed() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let chunk = seeded_chunk(&tmp, TranscriptionStatus::Queued);

        TranscriptionSidecar::write_success(&chunk, "stale transcript").expect("seed success");
        TranscriptionSidecar::write_error(&chunk, "boom").expect("write error");

        let stored: ChunkMetadata =
            serde_json::from_slice(&fs::read(&chunk.metadata_path).unwrap()).unwrap();
        assert_eq!(stored.transcription_status, TranscriptionStatus::Failed);
        assert!(stored.transcribed_at.is_some());
        assert_eq!(stored.transcript_text, None);
    }

    #[test]
    fn reset_for_regenerate_clears_transcribed_at() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let chunk = seeded_chunk(&tmp, TranscriptionStatus::Completed);
        let mut meta = sample_metadata(ChunkSource::Microphone, None);
        meta.transcription_status = TranscriptionStatus::Completed;
        meta.transcribed_at = Some(Utc::now());
        meta.transcript_text = Some("stale transcript".into());
        write_metadata(&chunk.metadata_path, &meta).expect("seed completed metadata");

        TranscriptionSidecar::reset_for_regenerate(&chunk).expect("reset");

        let stored: ChunkMetadata =
            serde_json::from_slice(&fs::read(&chunk.metadata_path).unwrap()).unwrap();
        assert_eq!(stored.transcription_status, TranscriptionStatus::Queued);
        assert_eq!(stored.transcribed_at, None);
        assert_eq!(stored.transcript_text, None);
    }
}
