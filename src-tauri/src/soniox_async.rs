use std::fmt;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock, mpsc};
use std::thread;
use std::time::Duration;

use reqwest::blocking::multipart::{Form, Part};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::cloud_transcription::{
    CloudSpeakerTurn, CloudTranscriptionError, CloudTranscriptionResponse,
    CloudTranscriptionResult, CloudTransportError, FailureCategory, POOL_IDLE_TIMEOUT,
    TranscriptionCredentials, TranscriptionFailure, failure_for_transport,
};
use crate::dictionary::DictionaryContext;
use crate::settings::TranscriptionLanguage;

const PROVIDER: &str = "Soniox";
const SONIOX_API_BASE_URL: &str = "https://api.soniox.com/v1";
const SONIOX_ASYNC_MODEL: &str = "stt-async-v6";
const SONIOX_REQUEST_TIMEOUT: Duration = Duration::from_secs(55);
const SONIOX_POLL_INTERVAL: Duration = Duration::from_secs(1);
const SONIOX_MAX_POLLS: usize = 1_800;
/// The longest audio file Soniox reads. It cannot be raised on request.
const SONIOX_MAX_AUDIO_MS: u64 = 300 * 60 * 1_000;
/// An upload may be as slow as half a megabit per second.
const SLOWEST_UPLOAD_BYTES_PER_SECOND: u64 = 62_500;
/// A long wait outlasts a sleeping Mac and a change of network: this many
/// requests in a row may fail before the job does.
const MAX_FAILED_READS: usize = 60;
/// Soniox refuses to delete a job while it runs, so this goes on for an hour.
const MAX_DELETE_ATTEMPTS: usize = 720;
const POLLS_PER_DELETE_ATTEMPT: u32 = 5;
const CANCEL_CHECK_INTERVAL: Duration = Duration::from_millis(100);
/// A pause inside a sentence that is long enough to start a new passage.
const PASSAGE_PAUSE_MS: u64 = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SonioxRestMethod {
    Get,
    Post,
    Delete,
}

#[derive(Clone)]
pub enum SonioxRestRequest {
    Upload {
        url: String,
        api_key: String,
        file_name: String,
        mime_type: &'static str,
        audio: Vec<u8>,
    },
    /// Reads the file while it is sent, and stops once `cancel` is set.
    UploadFile {
        url: String,
        api_key: String,
        file_name: String,
        mime_type: &'static str,
        audio_path: PathBuf,
        cancel: Arc<AtomicBool>,
    },
    Json {
        method: SonioxRestMethod,
        url: String,
        api_key: String,
        body: Option<Value>,
    },
}

pub trait SonioxAsyncTransport: Send + Sync {
    fn execute(
        &self,
        request: SonioxRestRequest,
    ) -> Result<CloudTranscriptionResponse, CloudTransportError>;
}

struct CancellableFile {
    file: File,
    cancel: Arc<AtomicBool>,
}

impl Read for CancellableFile {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        if self.cancel.load(Ordering::Acquire) {
            return Err(std::io::Error::other("canceled"));
        }
        self.file.read(buffer)
    }
}

fn upload_timeout(bytes: u64) -> Duration {
    SONIOX_REQUEST_TIMEOUT + Duration::from_secs(bytes / SLOWEST_UPLOAD_BYTES_PER_SECOND)
}

#[derive(Clone)]
struct ReqwestSonioxAsyncTransport {
    client: reqwest::blocking::Client,
}

impl ReqwestSonioxAsyncTransport {
    fn new() -> Result<Self, CloudTranscriptionError> {
        // Jobs share one client: building it reads the macOS trust store, which
        // takes about 85 ms.
        static CLIENT: OnceLock<reqwest::blocking::Client> = OnceLock::new();
        if let Some(client) = CLIENT.get().cloned() {
            return Ok(Self { client });
        }
        let client = reqwest::blocking::Client::builder()
            .timeout(SONIOX_REQUEST_TIMEOUT)
            .pool_idle_timeout(POOL_IDLE_TIMEOUT)
            .build()
            .map_err(|_| CloudTranscriptionError::Request(PROVIDER))?;
        Ok(Self {
            client: CLIENT.get_or_init(|| client).clone(),
        })
    }
}

impl SonioxAsyncTransport for ReqwestSonioxAsyncTransport {
    fn execute(
        &self,
        request: SonioxRestRequest,
    ) -> Result<CloudTranscriptionResponse, CloudTransportError> {
        let response = match request {
            SonioxRestRequest::Upload {
                url,
                api_key,
                file_name,
                mime_type,
                audio,
            } => {
                let part = Part::bytes(audio)
                    .file_name(file_name)
                    .mime_str(mime_type)
                    .map_err(|_| CloudTransportError::Request)?;
                self.client
                    .post(url)
                    .bearer_auth(api_key)
                    .multipart(Form::new().part("file", part))
                    .send()
            }
            SonioxRestRequest::UploadFile {
                url,
                api_key,
                file_name,
                mime_type,
                audio_path,
                cancel,
            } => {
                let file = File::open(audio_path).map_err(|_| CloudTransportError::Request)?;
                let bytes = file
                    .metadata()
                    .map_err(|_| CloudTransportError::Request)?
                    .len();
                // Soniox refuses an upload that does not say how long it is.
                let part = Part::reader_with_length(CancellableFile { file, cancel }, bytes)
                    .file_name(file_name)
                    .mime_str(mime_type)
                    .map_err(|_| CloudTransportError::Request)?;
                self.client
                    .post(url)
                    .timeout(upload_timeout(bytes))
                    .bearer_auth(api_key)
                    .multipart(Form::new().part("file", part))
                    .send()
            }
            SonioxRestRequest::Json {
                method,
                url,
                api_key,
                body,
            } => {
                let request = match method {
                    SonioxRestMethod::Get => self.client.get(url),
                    SonioxRestMethod::Post => self.client.post(url),
                    SonioxRestMethod::Delete => self.client.delete(url),
                }
                .bearer_auth(api_key);
                match body {
                    Some(body) => request.json(&body).send(),
                    None => request.send(),
                }
            }
        }
        .map_err(|error| {
            if error.is_timeout() {
                CloudTransportError::Timeout
            } else {
                CloudTransportError::Request
            }
        })?;

        let status = response.status().as_u16();
        let body = response.text().map_err(|_| CloudTransportError::Request)?;
        Ok(CloudTranscriptionResponse { status, body })
    }
}

#[derive(Clone)]
pub struct SonioxAsyncClient {
    base_url: String,
    api_key: Option<String>,
    transport: Arc<dyn SonioxAsyncTransport>,
    poll_interval: Duration,
    max_polls: usize,
}

impl fmt::Debug for SonioxAsyncClient {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("SonioxAsyncClient")
            .field("configured", &self.api_key.is_some())
            .field("poll_interval", &self.poll_interval)
            .field("max_polls", &self.max_polls)
            .finish_non_exhaustive()
    }
}

impl Default for SonioxAsyncClient {
    fn default() -> Self {
        Self::new(TranscriptionCredentials::default())
            .expect("the static Soniox HTTP client configuration is valid")
    }
}

impl SonioxAsyncClient {
    pub fn new(credentials: TranscriptionCredentials) -> Result<Self, CloudTranscriptionError> {
        let client = Self {
            base_url: SONIOX_API_BASE_URL.to_string(),
            api_key: credentials.soniox_api_key().map(str::to_string),
            transport: Arc::new(ReqwestSonioxAsyncTransport::new()?),
            poll_interval: SONIOX_POLL_INTERVAL,
            max_polls: SONIOX_MAX_POLLS,
        };
        #[cfg(test)]
        if let Some(base_url) = stand_in::BASE_URL.with_borrow(Clone::clone) {
            return Ok(Self {
                base_url,
                poll_interval: Duration::from_millis(10),
                ..client
            });
        }
        Ok(client)
    }

    #[cfg(test)]
    fn with_transport(
        credentials: TranscriptionCredentials,
        transport: Arc<dyn SonioxAsyncTransport>,
        poll_interval: Duration,
        max_polls: usize,
    ) -> Self {
        Self {
            base_url: SONIOX_API_BASE_URL.to_string(),
            api_key: credentials.soniox_api_key().map(str::to_string),
            transport,
            poll_interval,
            max_polls,
        }
    }

    pub fn transcribe(
        &self,
        audio_path: &Path,
        language_hints: &[TranscriptionLanguage],
        dictionary: &DictionaryContext,
    ) -> Result<String, CloudTranscriptionError> {
        let api_key = self
            .api_key
            .clone()
            .ok_or(CloudTranscriptionError::MissingKey(PROVIDER))?;
        let (audio, file_name, mime_type) = read_audio(audio_path)?;
        let upload = self.execute(SonioxRestRequest::Upload {
            url: format!("{}/files", self.base_url),
            api_key: api_key.clone(),
            file_name,
            mime_type,
            audio,
        })?;
        let file_id = response_id(&upload.body)?;
        let mut transcription_id = None;

        let result = (|| {
            let create = self.execute(SonioxRestRequest::Json {
                method: SonioxRestMethod::Post,
                url: format!("{}/transcriptions", self.base_url),
                api_key: api_key.clone(),
                body: Some(create_body(&file_id, language_hints, dictionary)),
            })?;
            let id = response_id(&create.body)?;
            transcription_id = Some(id.clone());
            self.wait_until_complete(&api_key, &id)?;
            let transcript = self.execute(SonioxRestRequest::Json {
                method: SonioxRestMethod::Get,
                url: format!("{}/transcriptions/{id}/transcript", self.base_url),
                api_key: api_key.clone(),
                body: None,
            })?;
            parse_transcript(&transcript.body)
        })();

        self.cleanup(&api_key, transcription_id.as_deref(), &file_id);
        result
    }

    /// Transcribes a whole recording in one request, so that a speaker keeps the
    /// same letter from start to end. A long recording takes minutes: setting
    /// `cancel` ends the wait at once, and what is already at Soniox is deleted
    /// in the background.
    pub fn transcribe_speakers(
        &self,
        audio_path: &Path,
        duration_ms: u64,
        language_hints: &[TranscriptionLanguage],
        dictionary: &DictionaryContext,
        cancel: &Arc<AtomicBool>,
    ) -> Result<CloudTranscriptionResult, CloudTranscriptionError> {
        let api_key = self
            .api_key
            .clone()
            .ok_or(CloudTranscriptionError::MissingKey(PROVIDER))?;
        if duration_ms > SONIOX_MAX_AUDIO_MS {
            return Err(CloudTranscriptionError::Failure(TranscriptionFailure {
                provider: Some(PROVIDER),
                http_status: None,
                provider_code: None,
                safe_message: "Soniox labels speakers in recordings of up to 5 hours. Start over \
                               without speaker labels to transcribe this one."
                    .to_string(),
                category: FailureCategory::Provider,
            }));
        }
        let (file_name, mime_type) = describe_audio(audio_path)?;
        File::open(audio_path).map_err(unreadable_audio)?;
        let upload = SonioxRestRequest::UploadFile {
            url: format!("{}/files", self.base_url),
            api_key: api_key.clone(),
            file_name,
            mime_type,
            audio_path: audio_path.to_path_buf(),
            cancel: cancel.clone(),
        };
        let mut body = create_body("", language_hints, dictionary);
        body["enable_speaker_diarization"] = json!(true);
        let mut client = self.clone();
        client.max_polls = client.max_polls.max((duration_ms / 1_000) as usize);

        let (sender, receiver) = mpsc::channel();
        let job_cancel = cancel.clone();
        thread::spawn(move || {
            let mut remote = Vec::new();
            let result = client.run_speaker_job(&api_key, upload, body, &job_cancel, &mut remote);
            // Children before parents: the job first, then its file.
            remote.reverse();
            remote.retain(|url| !client.delete(&api_key, url));
            let _ = sender.send(result);
            for _ in 0..MAX_DELETE_ATTEMPTS {
                if remote.is_empty() {
                    break;
                }
                thread::sleep(client.poll_interval * POLLS_PER_DELETE_ATTEMPT);
                remote.retain(|url| !client.delete(&api_key, url));
            }
        });
        loop {
            match receiver.recv_timeout(CANCEL_CHECK_INTERVAL) {
                Ok(result) => return result,
                Err(mpsc::RecvTimeoutError::Timeout) if cancel.load(Ordering::Acquire) => {
                    return Err(canceled());
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return Err(CloudTranscriptionError::Request(PROVIDER));
                }
            }
        }
    }

    /// Adds the address of everything it leaves at Soniox to `remote`.
    fn run_speaker_job(
        &self,
        api_key: &str,
        upload: SonioxRestRequest,
        mut body: Value,
        cancel: &AtomicBool,
        remote: &mut Vec<String>,
    ) -> Result<CloudTranscriptionResult, CloudTranscriptionError> {
        let go_on = || match cancel.load(Ordering::Acquire) {
            true => Err(canceled()),
            false => Ok(()),
        };
        let upload = self.execute(upload);
        if upload.is_err() {
            go_on()?;
        }
        let file_id = response_id(&upload?.body)?;
        remote.push(format!("{}/files/{file_id}", self.base_url));
        go_on()?;

        body["file_id"] = json!(file_id);
        let create = self.execute(SonioxRestRequest::Json {
            method: SonioxRestMethod::Post,
            url: format!("{}/transcriptions", self.base_url),
            api_key: api_key.to_string(),
            body: Some(body),
        })?;
        let job_url = format!(
            "{}/transcriptions/{}",
            self.base_url,
            response_id(&create.body)?
        );
        remote.push(job_url.clone());

        let read = |url: &str| {
            let mut failed = 0;
            loop {
                go_on()?;
                match self.execute(SonioxRestRequest::Json {
                    method: SonioxRestMethod::Get,
                    url: url.to_string(),
                    api_key: api_key.to_string(),
                    body: None,
                }) {
                    Err(error) if failed < MAX_FAILED_READS && is_temporary(&error) => {
                        failed += 1;
                        thread::sleep(self.poll_interval);
                    }
                    response => return response,
                }
            }
        };
        for _ in 0..self.max_polls {
            if is_complete(&read(&job_url)?.body)? {
                let transcript = read(&format!("{job_url}/transcript"))?;
                return parse_speaker_transcript(&transcript.body);
            }
            thread::sleep(self.poll_interval);
        }
        Err(poll_timeout())
    }

    /// Whether nothing is left to delete at `url`.
    fn delete(&self, api_key: &str, url: &str) -> bool {
        match self.execute(SonioxRestRequest::Json {
            method: SonioxRestMethod::Delete,
            url: url.to_string(),
            api_key: api_key.to_string(),
            body: None,
        }) {
            Ok(_) => true,
            Err(CloudTranscriptionError::Failure(failure)) if failure.http_status == Some(409) => {
                false
            }
            Err(error) => !is_temporary(&error),
        }
    }

    fn wait_until_complete(
        &self,
        api_key: &str,
        transcription_id: &str,
    ) -> Result<(), CloudTranscriptionError> {
        for _ in 0..self.max_polls {
            let response = self.execute(SonioxRestRequest::Json {
                method: SonioxRestMethod::Get,
                url: format!("{}/transcriptions/{transcription_id}", self.base_url),
                api_key: api_key.to_string(),
                body: None,
            })?;
            if is_complete(&response.body)? {
                return Ok(());
            }
            thread::sleep(self.poll_interval);
        }
        Err(poll_timeout())
    }

    fn execute(
        &self,
        request: SonioxRestRequest,
    ) -> Result<CloudTranscriptionResponse, CloudTranscriptionError> {
        let response = self.transport.execute(request).map_err(|error| {
            CloudTranscriptionError::Failure(failure_for_transport(PROVIDER, error))
        })?;
        if !(200..300).contains(&response.status) {
            let value = serde_json::from_str::<Value>(&response.body).unwrap_or(Value::Null);
            return Err(CloudTranscriptionError::Failure(soniox_failure_from_value(
                Some(response.status),
                &value,
            )));
        }
        Ok(response)
    }

    fn cleanup(&self, api_key: &str, transcription_id: Option<&str>, file_id: &str) {
        if let Some(transcription_id) = transcription_id {
            let _ = self.transport.execute(SonioxRestRequest::Json {
                method: SonioxRestMethod::Delete,
                url: format!("{}/transcriptions/{transcription_id}", self.base_url),
                api_key: api_key.to_string(),
                body: None,
            });
        }
        let _ = self.transport.execute(SonioxRestRequest::Json {
            method: SonioxRestMethod::Delete,
            url: format!("{}/files/{file_id}", self.base_url),
            api_key: api_key.to_string(),
            body: None,
        });
    }
}

/// Whether a job is done. A job that failed is an error.
fn is_complete(body: &str) -> Result<bool, CloudTranscriptionError> {
    let value: Value = serde_json::from_str(body)
        .map_err(|_| CloudTranscriptionError::InvalidResponse(PROVIDER))?;
    match value.get("status").and_then(Value::as_str) {
        Some("queued" | "processing") => Ok(false),
        Some("completed") => Ok(true),
        // The reference of the endpoint says `error`, the page on errors `failed`.
        Some("error" | "failed") => Err(CloudTranscriptionError::Failure(
            soniox_failure_from_value(None, &value),
        )),
        _ => Err(CloudTranscriptionError::InvalidResponse(PROVIDER)),
    }
}

fn poll_timeout() -> CloudTranscriptionError {
    CloudTranscriptionError::Failure(TranscriptionFailure {
        provider: Some(PROVIDER),
        http_status: None,
        provider_code: Some("poll_timeout".to_string()),
        safe_message: "Soniox transcription timed out".to_string(),
        category: FailureCategory::Transport,
    })
}

fn canceled() -> CloudTranscriptionError {
    CloudTranscriptionError::Failure(TranscriptionFailure {
        provider: Some(PROVIDER),
        http_status: None,
        provider_code: None,
        safe_message: "Soniox transcription was canceled".to_string(),
        category: FailureCategory::Cancelled,
    })
}

/// Whether the same request may work a moment later.
fn is_temporary(error: &CloudTranscriptionError) -> bool {
    matches!(error, CloudTranscriptionError::Failure(failure)
        if matches!(failure.category, FailureCategory::Transport | FailureCategory::RateLimit)
            || failure.http_status.is_some_and(|status| status >= 500))
}

fn create_body(
    file_id: &str,
    language_hints: &[TranscriptionLanguage],
    dictionary: &DictionaryContext,
) -> Value {
    let mut body = json!({
        "model": SONIOX_ASYNC_MODEL,
        "file_id": file_id,
        "client_reference_id": format!("WakeNote/{}", env!("CARGO_PKG_VERSION")),
    });
    let hints: Vec<_> = crate::settings::normalize_language_hints(language_hints)
        .into_iter()
        .filter_map(TranscriptionLanguage::whisper_code)
        .collect();
    if !hints.is_empty() {
        body["language_hints"] = json!(hints);
    }
    let terms = dictionary.canonical_terms();
    if !terms.is_empty() {
        body["context"] = json!({ "terms": terms });
    }
    body
}

fn response_id(body: &str) -> Result<String, CloudTranscriptionError> {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|value| value.get("id").and_then(Value::as_str).map(str::to_string))
        .filter(|id| !id.trim().is_empty())
        .ok_or(CloudTranscriptionError::InvalidResponse(PROVIDER))
}

fn parse_transcript(body: &str) -> Result<String, CloudTranscriptionError> {
    let value: Value = serde_json::from_str(body)
        .map_err(|_| CloudTranscriptionError::InvalidResponse(PROVIDER))?;
    let text = value
        .get("text")
        .and_then(Value::as_str)
        .ok_or(CloudTranscriptionError::InvalidResponse(PROVIDER))?
        .trim();
    if text.is_empty() {
        return Err(CloudTranscriptionError::EmptyTranscript(PROVIDER));
    }
    Ok(text.to_string())
}

/// Joins the tokens into passages, one for each sentence, as a reader plays and
/// highlights them. Speakers get letters in the order they are first heard.
fn parse_speaker_transcript(
    body: &str,
) -> Result<CloudTranscriptionResult, CloudTranscriptionError> {
    #[derive(Deserialize)]
    struct Transcript {
        text: String,
        #[serde(default)]
        tokens: Vec<Token>,
    }
    #[derive(Deserialize)]
    struct Token {
        #[serde(default)]
        text: Option<String>,
        #[serde(default)]
        start_ms: u64,
        #[serde(default)]
        end_ms: u64,
        #[serde(default)]
        speaker: Option<String>,
    }

    let Transcript { text, tokens } = serde_json::from_str(body)
        .map_err(|_| CloudTranscriptionError::InvalidResponse(PROVIDER))?;
    let mut heard: Vec<String> = Vec::new();
    let mut turns: Vec<CloudSpeakerTurn> = Vec::new();
    // Text before the first known speaker belongs to that speaker.
    let mut speaker = tokens.iter().find_map(|token| token.speaker.clone());
    for token in tokens {
        let Some(text) = token.text.filter(|text| !text.is_empty()) else {
            continue;
        };
        if text.trim().is_empty() {
            if let Some(turn) = turns.last_mut() {
                turn.text.push_str(&text);
            }
            continue;
        }
        speaker = token.speaker.or(speaker);
        let Some(speaker) = &speaker else { break };
        let position = heard.iter().position(|known| known == speaker);
        let position = position.unwrap_or_else(|| {
            heard.push(speaker.clone());
            heard.len() - 1
        });
        let speaker_id = speaker_letter(position);
        match turns.last_mut() {
            Some(turn)
                if turn.speaker_id == speaker_id
                    && !starts_passage(turn, &text, token.start_ms) =>
            {
                turn.text.push_str(&text);
                turn.end_ms = turn.end_ms.max(token.end_ms);
            }
            _ => turns.push(CloudSpeakerTurn {
                speaker_id,
                start_ms: token.start_ms,
                end_ms: token.end_ms.max(token.start_ms),
                text,
            }),
        }
    }
    for turn in &mut turns {
        turn.text = turn.text.split_whitespace().collect::<Vec<_>>().join(" ");
    }
    turns.retain(|turn| !turn.text.is_empty());
    let text = text.trim();
    if text.is_empty() && turns.is_empty() {
        return Err(CloudTranscriptionError::EmptyTranscript(PROVIDER));
    }
    Ok(CloudTranscriptionResult {
        text: text.to_string(),
        speaker_turns: turns,
    })
}

/// `A`, `B` and so on. Soniox tells at most 15 speakers apart.
fn speaker_letter(position: usize) -> String {
    match u8::try_from(position) {
        Ok(letter @ 0..26) => char::from(b'A' + letter).to_string(),
        _ => (position + 1).to_string(),
    }
}

/// Whether `next` begins a sentence, or follows a long pause. A period inside
/// `3.5` or a web address is not followed by a space.
fn starts_passage(turn: &CloudSpeakerTurn, next: &str, start_ms: u64) -> bool {
    let said = turn.text.trim_end();
    let new_word = said.len() < turn.text.len() || next.starts_with(char::is_whitespace);
    next.trim_start().starts_with(char::is_alphanumeric)
        && ((new_word && said.ends_with(['.', '?', '!', '…']))
            || said.ends_with(['。', '？', '！'])
            || start_ms.saturating_sub(turn.end_ms) >= PASSAGE_PAUSE_MS)
}

fn soniox_failure_from_value(status: Option<u16>, value: &Value) -> TranscriptionFailure {
    let provider_code = value
        .get("error_type")
        .and_then(Value::as_str)
        .map(str::to_string);
    let request_id = value.get("request_id").and_then(Value::as_str);
    let category = if status == Some(402)
        || matches!(
            provider_code.as_deref(),
            Some(
                "organization_balance_exhausted"
                    | "organization_monthly_budget_exhausted"
                    | "project_monthly_budget_exhausted"
            )
        ) {
        FailureCategory::BillingLimit
    } else if status == Some(429) || provider_code.as_deref() == Some("limit_exceeded") {
        FailureCategory::RateLimit
    } else if matches!(status, Some(401 | 403))
        || provider_code.as_deref() == Some("unauthenticated")
    {
        FailureCategory::Authentication
    } else {
        FailureCategory::Provider
    };
    let mut safe_message = match status {
        Some(status) => format!("Soniox transcription failed with HTTP {status}"),
        None => "Soniox transcription failed".to_string(),
    };
    if let Some(code) = provider_code.as_deref() {
        safe_message.push_str(&format!(" ({code})"));
    }
    if let Some(request_id) = request_id {
        safe_message.push_str(&format!(" [request {request_id}]"));
    }
    TranscriptionFailure {
        provider: Some(PROVIDER),
        http_status: status,
        provider_code,
        safe_message,
        category,
    }
}

fn read_audio(
    audio_path: &Path,
) -> Result<(Vec<u8>, String, &'static str), CloudTranscriptionError> {
    let (file_name, mime_type) = describe_audio(audio_path)?;
    let audio = std::fs::read(audio_path).map_err(unreadable_audio)?;
    Ok((audio, file_name, mime_type))
}

fn unreadable_audio(error: std::io::Error) -> CloudTranscriptionError {
    CloudTranscriptionError::Audio {
        provider: PROVIDER,
        message: error.to_string(),
    }
}

fn describe_audio(audio_path: &Path) -> Result<(String, &'static str), CloudTranscriptionError> {
    let extension = audio_path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .ok_or(CloudTranscriptionError::UnsupportedAudioFormat(PROVIDER))?;
    let mime_type = match extension.as_str() {
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        _ => return Err(CloudTranscriptionError::UnsupportedAudioFormat(PROVIDER)),
    };
    let file_name = audio_path
        .file_name()
        .and_then(|file_name| file_name.to_str())
        .filter(|file_name| !file_name.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("audio.{extension}"));
    Ok((file_name, mime_type))
}

/// A local server in the place of Soniox. It answers in the documented form and
/// keeps what it was asked.
#[cfg(test)]
pub(crate) mod stand_in {
    use std::cell::RefCell;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    use serde_json::{Value, json};

    thread_local! {
        /// Where the clients made on this thread send their requests.
        pub(super) static BASE_URL: RefCell<Option<String>> = const { RefCell::new(None) };
    }

    #[derive(Clone)]
    pub(crate) struct Asked {
        /// Such as `GET /v1/transcriptions/job-1`.
        pub what: String,
        pub head: String,
        pub body: Vec<u8>,
    }

    pub(crate) struct StandIn {
        asked: Arc<Mutex<Vec<Asked>>>,
    }

    impl StandIn {
        /// `answer` gets each request and how often the same one came before.
        pub fn start(
            answer: impl Fn(&Asked, usize) -> (u16, Value) + Send + Sync + 'static,
        ) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").expect("listener");
            let base_url = format!("http://{}/v1", listener.local_addr().expect("address"));
            BASE_URL.set(Some(base_url));
            let asked = Arc::new(Mutex::new(Vec::new()));
            let log = asked.clone();
            let answer = Arc::new(answer);
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    let (log, answer) = (log.clone(), answer.clone());
                    std::thread::spawn(move || serve(stream, &log, &*answer));
                }
            });
            Self { asked }
        }

        /// Another server that is already listening.
        pub fn at(base_url: &str) -> Self {
            BASE_URL.set(Some(base_url.to_string()));
            Self {
                asked: Arc::default(),
            }
        }

        /// A job that goes through `states` and then has `transcript`.
        pub fn with_job(states: &'static [&'static str], transcript: Value) -> Self {
            Self::start(move |asked, before| match asked.what.as_str() {
                "POST /v1/files" => (201, file()),
                "POST /v1/transcriptions" => (201, job("queued")),
                "GET /v1/transcriptions/job-1" => (200, job(states[before.min(states.len() - 1)])),
                "GET /v1/transcriptions/job-1/transcript" => (200, transcript.clone()),
                _ => (204, Value::Null),
            })
        }

        pub fn asked(&self) -> Vec<Asked> {
            self.asked.lock().expect("asked").clone()
        }

        pub fn count(&self, what: &str) -> usize {
            self.asked()
                .iter()
                .filter(|asked| asked.what == what)
                .count()
        }

        pub fn wait_for(&self, what: &str, times: usize) {
            let started = Instant::now();
            while self.count(what) < times {
                assert!(started.elapsed() < Duration::from_secs(10), "no {what}");
                std::thread::sleep(Duration::from_millis(5));
            }
        }
    }

    impl Drop for StandIn {
        fn drop(&mut self) {
            BASE_URL.set(None);
        }
    }

    fn serve(
        stream: TcpStream,
        log: &Mutex<Vec<Asked>>,
        answer: &(dyn Fn(&Asked, usize) -> (u16, Value) + Send + Sync),
    ) {
        let mut reader = BufReader::new(stream);
        let mut head = String::new();
        while !head.ends_with("\r\n\r\n") {
            if reader.read_line(&mut head).unwrap_or(0) == 0 {
                return;
            }
        }
        let head = head.to_ascii_lowercase();
        let length = head
            .lines()
            .find_map(|line| line.strip_prefix("content-length: "))
            .map_or(0, |length| length.parse().expect("length"));
        let mut body = vec![0; length];
        if reader.read_exact(&mut body).is_err() {
            return;
        }
        let mut words = head.split(' ');
        let what = format!(
            "{} {}",
            words.next().unwrap_or_default().to_uppercase(),
            words.next().unwrap_or_default()
        );
        let asked = Asked { what, head, body };
        let before = {
            let mut log = log.lock().expect("asked");
            let before = log.iter().filter(|other| other.what == asked.what).count();
            log.push(asked.clone());
            before
        };
        let (status, value) = answer(&asked, before);
        let body = if status == 204 {
            String::new()
        } else {
            value.to_string()
        };
        let _ = write!(
            reader.get_mut(),
            "HTTP/1.1 {status} Answer\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        );
    }

    pub(crate) fn file() -> Value {
        json!({
            "id": "file-1",
            "filename": "audio.wav",
            "size": 123456,
            "created_at": "2026-12-30T00:00:00Z",
            "client_reference_id": null
        })
    }

    pub(crate) fn job(status: &str) -> Value {
        json!({
            "id": "job-1",
            "status": status,
            "created_at": "2026-12-30T00:00:00Z",
            "model": "stt-async-v6",
            "audio_url": null,
            "file_id": "file-1",
            "filename": "audio.wav",
            "language_hints": ["en", "ko"],
            "enable_speaker_diarization": true,
            "enable_language_identification": false,
            "audio_duration_ms": 1000,
            "error_type": null,
            "error_message": null
        })
    }

    pub(crate) fn failed_job(error_type: &str) -> Value {
        let mut failed = job("error");
        failed["error_type"] = json!(error_type);
        failed["error_message"] = json!("private provider prose");
        failed
    }

    pub(crate) fn error(status: u16, error_type: &str) -> (u16, Value) {
        let error = json!({
            "status_code": status,
            "error_type": error_type,
            "message": "private provider prose",
            "validation_errors": [],
            "request_id": "request-1"
        });
        (status, error)
    }

    /// `(speaker, start_ms, text)` for each token.
    pub(crate) fn transcript(tokens: &[(Option<&str>, u64, &str)]) -> Value {
        let text: String = tokens.iter().map(|(.., text)| *text).collect();
        let tokens: Vec<_> = tokens
            .iter()
            .map(|(speaker, start_ms, text)| {
                let mut token = json!({
                    "text": text,
                    "start_ms": start_ms,
                    "end_ms": start_ms + 100,
                    "confidence": 0.95
                });
                if let Some(speaker) = speaker {
                    token["speaker"] = json!(speaker);
                }
                token
            })
            .collect();
        json!({ "id": "job-1", "text": text, "tokens": tokens })
    }
}

#[cfg(test)]
mod tests {
    use std::collections::VecDeque;
    use std::path::Path;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use serde_json::json;

    use super::stand_in::{StandIn, transcript};
    use super::*;
    use crate::cloud_transcription::{
        CloudTranscriptionError, CloudTranscriptionResponse, CloudTransportError, FailureCategory,
        TranscriptionCredentials,
    };
    use crate::dictionary::DictionaryContext;
    use crate::settings::{DictionaryEntry, TranscriptionLanguage};

    struct ScriptedTransport {
        requests: Mutex<Vec<SonioxRestRequest>>,
        responses: Mutex<VecDeque<Result<CloudTranscriptionResponse, CloudTransportError>>>,
    }

    impl ScriptedTransport {
        fn new(
            responses: impl IntoIterator<Item = Result<CloudTranscriptionResponse, CloudTransportError>>,
        ) -> Arc<Self> {
            Arc::new(Self {
                requests: Mutex::new(Vec::new()),
                responses: Mutex::new(responses.into_iter().collect()),
            })
        }
    }

    impl SonioxAsyncTransport for ScriptedTransport {
        fn execute(
            &self,
            request: SonioxRestRequest,
        ) -> Result<CloudTranscriptionResponse, CloudTransportError> {
            self.requests.lock().expect("requests").push(request);
            self.responses
                .lock()
                .expect("responses")
                .pop_front()
                .expect("scripted response")
        }
    }

    fn response(status: u16, body: serde_json::Value) -> CloudTranscriptionResponse {
        CloudTranscriptionResponse {
            status,
            body: body.to_string(),
        }
    }

    fn empty_response(status: u16) -> CloudTranscriptionResponse {
        CloudTranscriptionResponse {
            status,
            body: String::new(),
        }
    }

    fn audio_fixture() -> (tempfile::TempDir, std::path::PathBuf) {
        let directory = tempfile::tempdir().expect("tempdir");
        let path = directory.path().join("sample.wav");
        std::fs::write(&path, b"audio bytes").expect("audio fixture");
        (directory, path)
    }

    fn client(transport: Arc<ScriptedTransport>, key: Option<&str>) -> SonioxAsyncClient {
        client_with_max_polls(transport, key, 8)
    }

    fn client_with_max_polls(
        transport: Arc<ScriptedTransport>,
        key: Option<&str>,
        max_polls: usize,
    ) -> SonioxAsyncClient {
        SonioxAsyncClient::with_transport(
            TranscriptionCredentials::new(None, None, key.map(str::to_string)),
            transport,
            Duration::ZERO,
            max_polls,
        )
    }

    #[test]
    fn soniox_async_runs_documented_flow_with_hints_context_and_cleanup() {
        let (_directory, audio_path) = audio_fixture();
        let transport = ScriptedTransport::new([
            Ok(response(200, json!({ "id": "file-1" }))),
            Ok(response(200, json!({ "id": "transcription-1" }))),
            Ok(response(200, json!({ "status": "queued" }))),
            Ok(response(200, json!({ "status": "processing" }))),
            Ok(response(200, json!({ "status": "completed" }))),
            Ok(response(
                200,
                json!({ "text": "WakeNote works", "tokens": [] }),
            )),
            Ok(empty_response(204)),
            Ok(empty_response(204)),
        ]);
        let dictionary = DictionaryContext::compile(
            true,
            &[DictionaryEntry {
                id: "wake".into(),
                term: "WakeNote".into(),
                aliases: Vec::new(),
                enabled: true,
            }],
        );

        let text = client(transport.clone(), Some("soniox-secret"))
            .transcribe(
                &audio_path,
                &[TranscriptionLanguage::En, TranscriptionLanguage::Ko],
                &dictionary,
            )
            .expect("transcript");

        assert_eq!(text, "WakeNote works");
        let requests = transport.requests.lock().expect("requests");
        assert_eq!(requests.len(), 8);
        let SonioxRestRequest::Json {
            body: Some(body), ..
        } = &requests[1]
        else {
            panic!("create request")
        };
        assert_eq!(body["model"], "stt-async-v6");
        assert_eq!(SONIOX_ASYNC_MODEL, "stt-async-v6");
        assert_eq!(body["file_id"], "file-1");
        assert_eq!(body["language_hints"], json!(["en", "ko"]));
        assert_eq!(body["context"]["terms"], json!(["WakeNote"]));
        assert!(matches!(
            &requests[6],
            SonioxRestRequest::Json { method: SonioxRestMethod::Delete, url, .. }
                if url.ends_with("/transcriptions/transcription-1")
        ));
        assert!(matches!(
            &requests[7],
            SonioxRestRequest::Json { method: SonioxRestMethod::Delete, url, .. }
                if url.ends_with("/files/file-1")
        ));
    }

    #[test]
    fn soniox_async_auto_omits_language_hints_and_missing_key_precedes_file_io() {
        let (_directory, audio_path) = audio_fixture();
        let transport = ScriptedTransport::new([
            Ok(response(200, json!({ "id": "file-1" }))),
            Ok(response(200, json!({ "id": "transcription-1" }))),
            Ok(response(200, json!({ "status": "completed" }))),
            Ok(response(200, json!({ "text": "hello" }))),
            Ok(empty_response(204)),
            Ok(empty_response(204)),
        ]);
        client(transport.clone(), Some("key"))
            .transcribe(&audio_path, &[], &DictionaryContext::default())
            .expect("transcript");
        let requests = transport.requests.lock().expect("requests");
        let SonioxRestRequest::Json {
            body: Some(body), ..
        } = &requests[1]
        else {
            panic!("create request")
        };
        assert!(body.get("language_hints").is_none());
        assert!(body.get("context").is_none());
        drop(requests);

        let missing_transport = ScriptedTransport::new([]);
        assert_eq!(
            client(missing_transport.clone(), None).transcribe(
                Path::new("/definitely/missing.wav"),
                &[],
                &DictionaryContext::default(),
            ),
            Err(CloudTranscriptionError::MissingKey("Soniox"))
        );
        assert!(missing_transport.requests.lock().unwrap().is_empty());
    }

    #[test]
    fn soniox_async_distinguishes_blank_malformed_and_safe_provider_errors() {
        for (transcript, expected) in [
            (
                json!({ "text": "   " }),
                CloudTranscriptionError::EmptyTranscript("Soniox"),
            ),
            (
                json!({ "tokens": [] }),
                CloudTranscriptionError::InvalidResponse("Soniox"),
            ),
        ] {
            let (_directory, audio_path) = audio_fixture();
            let transport = ScriptedTransport::new([
                Ok(response(200, json!({ "id": "file-1" }))),
                Ok(response(200, json!({ "id": "transcription-1" }))),
                Ok(response(200, json!({ "status": "completed" }))),
                Ok(response(200, transcript)),
                Ok(empty_response(204)),
                Ok(empty_response(204)),
            ]);
            assert_eq!(
                client(transport, Some("key")).transcribe(
                    &audio_path,
                    &[],
                    &DictionaryContext::default(),
                ),
                Err(expected)
            );
        }

        for error_type in [
            "organization_balance_exhausted",
            "organization_monthly_budget_exhausted",
            "project_monthly_budget_exhausted",
        ] {
            let (_directory, audio_path) = audio_fixture();
            let transport = ScriptedTransport::new([
                Ok(response(200, json!({ "id": "file-1" }))),
                Ok(response(200, json!({ "id": "transcription-1" }))),
                Ok(response(
                    200,
                    json!({
                        "status": "error",
                        "error_type": error_type,
                        "error_message": "private soniox provider prose",
                        "request_id": "request-1"
                    }),
                )),
                Ok(empty_response(204)),
                Ok(empty_response(204)),
            ]);
            let error = client(transport, Some("key"))
                .transcribe(&audio_path, &[], &DictionaryContext::default())
                .expect_err("provider error");
            let CloudTranscriptionError::Failure(failure) = error else {
                panic!("typed failure")
            };
            assert_eq!(failure.http_status, None);
            assert_eq!(failure.category, FailureCategory::BillingLimit);
            assert_eq!(failure.provider_code.as_deref(), Some(error_type));
            assert!(failure.safe_message.contains("request-1"));
            assert!(!failure.safe_message.contains("private"));
        }
    }

    #[test]
    fn soniox_async_cleanup_failures_do_not_replace_success() {
        let (_directory, audio_path) = audio_fixture();
        let transport = ScriptedTransport::new([
            Ok(response(200, json!({ "id": "file-1" }))),
            Ok(response(200, json!({ "id": "transcription-1" }))),
            Ok(response(200, json!({ "status": "completed" }))),
            Ok(response(200, json!({ "text": "kept" }))),
            Ok(response(500, json!({ "error_type": "internal_error" }))),
            Err(CloudTransportError::Request),
        ]);

        assert_eq!(
            client(transport.clone(), Some("key"))
                .transcribe(&audio_path, &[], &DictionaryContext::default(),)
                .expect("successful transcript"),
            "kept"
        );
        assert_eq!(transport.requests.lock().unwrap().len(), 6);
    }

    #[test]
    fn soniox_async_classifies_http_errors_without_exposing_provider_prose() {
        for (status, error_type, expected_category) in [
            (401, "unauthenticated", FailureCategory::Authentication),
            (
                402,
                "organization_balance_exhausted",
                FailureCategory::BillingLimit,
            ),
            (429, "limit_exceeded", FailureCategory::RateLimit),
        ] {
            let (_directory, audio_path) = audio_fixture();
            let transport = ScriptedTransport::new([Ok(response(
                status,
                json!({
                    "error_type": error_type,
                    "error_message": "private provider prose",
                    "request_id": "request-1"
                }),
            ))]);

            let error = client(transport, Some("key"))
                .transcribe(&audio_path, &[], &DictionaryContext::default())
                .expect_err("provider error");
            let CloudTranscriptionError::Failure(failure) = error else {
                panic!("typed failure")
            };
            assert_eq!(failure.category, expected_category);
            assert_eq!(failure.http_status, Some(status));
            assert!(failure.safe_message.contains("request-1"));
            assert!(!failure.safe_message.contains("private"));
        }
    }

    #[test]
    fn soniox_async_times_out_and_rejects_unknown_statuses_with_cleanup() {
        let (_directory, audio_path) = audio_fixture();
        let timeout_transport = ScriptedTransport::new([
            Ok(response(200, json!({ "id": "file-1" }))),
            Ok(response(200, json!({ "id": "transcription-1" }))),
            Ok(response(200, json!({ "status": "processing" }))),
            Ok(empty_response(204)),
            Ok(empty_response(204)),
        ]);
        let timeout = client_with_max_polls(timeout_transport.clone(), Some("key"), 1)
            .transcribe(&audio_path, &[], &DictionaryContext::default())
            .expect_err("poll timeout");
        let CloudTranscriptionError::Failure(failure) = timeout else {
            panic!("typed failure")
        };
        assert_eq!(failure.provider_code.as_deref(), Some("poll_timeout"));
        assert_eq!(failure.category, FailureCategory::Transport);
        assert_eq!(timeout_transport.requests.lock().unwrap().len(), 5);

        let unknown_transport = ScriptedTransport::new([
            Ok(response(200, json!({ "id": "file-1" }))),
            Ok(response(200, json!({ "id": "transcription-1" }))),
            Ok(response(200, json!({ "status": "paused" }))),
            Ok(empty_response(204)),
            Ok(empty_response(204)),
        ]);
        assert_eq!(
            client(unknown_transport.clone(), Some("key")).transcribe(
                &audio_path,
                &[],
                &DictionaryContext::default(),
            ),
            Err(CloudTranscriptionError::InvalidResponse("Soniox"))
        );
        assert_eq!(unknown_transport.requests.lock().unwrap().len(), 5);
    }

    #[test]
    fn soniox_async_cleans_up_uploaded_file_when_creation_fails() {
        let (_directory, audio_path) = audio_fixture();
        let transport = ScriptedTransport::new([
            Ok(response(200, json!({ "id": "file-1" }))),
            Ok(response(500, json!({ "error_type": "internal_error" }))),
            Ok(empty_response(204)),
        ]);

        client(transport.clone(), Some("key"))
            .transcribe(&audio_path, &[], &DictionaryContext::default())
            .expect_err("creation failure");

        let requests = transport.requests.lock().unwrap();
        assert_eq!(requests.len(), 3);
        assert!(matches!(
            &requests[2],
            SonioxRestRequest::Json { method: SonioxRestMethod::Delete, url, .. }
                if url.ends_with("/files/file-1")
        ));
    }

    fn speakers(
        audio_path: &Path,
        cancel: &Arc<AtomicBool>,
    ) -> Result<CloudTranscriptionResult, CloudTranscriptionError> {
        let key = TranscriptionCredentials::new(None, None, Some("soniox-secret".into()));
        SonioxAsyncClient::new(key)
            .expect("client")
            .transcribe_speakers(
                audio_path,
                1_000,
                &[TranscriptionLanguage::Ko],
                &DictionaryContext::default(),
                cancel,
            )
    }

    fn failure(error: CloudTranscriptionError) -> TranscriptionFailure {
        let CloudTranscriptionError::Failure(failure) = error else {
            panic!("a failure: {error}")
        };
        failure
    }

    fn turns(result: &CloudTranscriptionResult) -> Vec<(&str, u64, u64, &str)> {
        result
            .speaker_turns
            .iter()
            .map(|turn| {
                (
                    turn.speaker_id.as_str(),
                    turn.start_ms,
                    turn.end_ms,
                    turn.text.as_str(),
                )
            })
            .collect()
    }

    #[test]
    fn a_labeled_recording_is_sent_as_it_is_and_deleted_at_soniox() {
        let (_directory, audio_path) = audio_fixture();
        let soniox = StandIn::with_job(
            &["queued", "processing", "completed"],
            transcript(&[
                (Some("2"), 0, "How"),
                (Some("2"), 100, " are"),
                (Some("2"), 200, " you?"),
                (Some("1"), 300, "I am fan"),
                (Some("1"), 400, "tastic."),
            ]),
        );

        let result = speakers(&audio_path, &Arc::default()).expect("transcript");

        assert_eq!(
            turns(&result),
            [
                ("A", 0, 300, "How are you?"),
                ("B", 300, 500, "I am fantastic.")
            ]
        );
        let asked = soniox.asked();
        let steps: Vec<_> = asked.iter().map(|asked| asked.what.as_str()).collect();
        assert_eq!(
            steps,
            [
                "POST /v1/files",
                "POST /v1/transcriptions",
                "GET /v1/transcriptions/job-1",
                "GET /v1/transcriptions/job-1",
                "GET /v1/transcriptions/job-1",
                "GET /v1/transcriptions/job-1/transcript",
                "DELETE /v1/transcriptions/job-1",
                "DELETE /v1/files/file-1",
            ]
        );
        for asked in &asked {
            assert!(asked.head.contains("authorization: bearer soniox-secret"));
        }
        assert!(asked[0].head.contains("content-length: "));
        let upload = String::from_utf8_lossy(&asked[0].body);
        assert!(upload.contains("name=\"file\"; filename=\"sample.wav\""));
        assert!(upload.contains("\r\n\r\naudio bytes\r\n"));
        let create: Value = serde_json::from_slice(&asked[1].body).expect("create");
        assert_eq!(create["model"], "stt-async-v6");
        assert_eq!(create["file_id"], "file-1");
        assert_eq!(create["enable_speaker_diarization"], true);
        assert_eq!(create["language_hints"], json!(["ko"]));
    }

    #[test]
    fn tokens_become_one_passage_for_each_sentence_and_speaker() {
        let parse =
            |value: Value| parse_speaker_transcript(&value.to_string()).expect("transcript");

        // Text before the first known speaker, and between two of the same one.
        let result = parse(transcript(&[
            (None, 0, "네"),
            (None, 100, ", "),
            (Some("7"), 200, "좋습니다."),
            (Some("7"), 300, " "),
            (None, 400, "버전 3"),
            (Some("7"), 500, ".5"),
            (Some("7"), 600, "는 wakenote.app에서"),
            (Some("3"), 700, "언제요?"),
            (None, 800, "!"),
            (Some("7"), 900, " 내일요"),
        ]));
        assert_eq!(
            turns(&result),
            [
                ("A", 0, 300, "네, 좋습니다."),
                ("A", 400, 700, "버전 3.5는 wakenote.app에서"),
                ("B", 700, 900, "언제요?!"),
                ("A", 900, 1_000, "내일요"),
            ]
        );
        assert_eq!(
            result.text,
            "네, 좋습니다. 버전 3.5는 wakenote.app에서언제요?! 내일요"
        );

        // A long pause, sentences without spaces, and a line break.
        let result = parse(transcript(&[
            (Some("1"), 0, "そうです。"),
            (Some("1"), 100, "」"),
            (Some("1"), 200, "はい。"),
            (Some("1"), 300, "次は"),
            (Some("1"), 2_400, "資料\nです"),
        ]));
        assert_eq!(
            turns(&result),
            [
                ("A", 0, 300, "そうです。」はい。"),
                ("A", 300, 400, "次は"),
                ("A", 2_400, 2_500, "資料 です"),
            ]
        );

        // Tokens without text, or with less than is documented.
        let result = parse(json!({
            "id": "job-1",
            "text": "Hello",
            "tokens": [
                { "text": "", "start_ms": 0, "end_ms": 10, "speaker": "1" },
                { "start_ms": 10, "end_ms": 20, "speaker": "2" },
                { "text": null, "speaker": "2" },
                { "text": "Hello", "start_ms": 30, "end_ms": 40, "speaker": "3" },
                { "text": " ", "start_ms": 50, "end_ms": 60, "speaker": "4" }
            ]
        }));
        assert_eq!(turns(&result), [("A", 30, 40, "Hello")]);

        // No speaker at all still is a transcript.
        let result = parse(transcript(&[(None, 0, "Hello"), (None, 100, " there")]));
        assert_eq!(result.text, "Hello there");
        assert!(result.speaker_turns.is_empty());

        let blank = transcript(&[(Some("1"), 0, " ")]).to_string();
        assert_eq!(
            parse_speaker_transcript(&blank),
            Err(CloudTranscriptionError::EmptyTranscript("Soniox"))
        );
        assert_eq!(
            parse_speaker_transcript("{\"tokens\": []}"),
            Err(CloudTranscriptionError::InvalidResponse("Soniox"))
        );
        assert_eq!(speaker_letter(14), "O");
        assert_eq!(speaker_letter(26), "27");
    }

    #[test]
    fn a_failed_job_gives_its_reason_and_leaves_nothing_at_soniox() {
        let (_directory, audio_path) = audio_fixture();
        let soniox = StandIn::start(|asked, _| match asked.what.as_str() {
            "POST /v1/files" => (201, stand_in::file()),
            "POST /v1/transcriptions" => (201, stand_in::job("queued")),
            "GET /v1/transcriptions/job-1" => (200, stand_in::failed_job("file_download_failed")),
            _ => (204, Value::Null),
        });
        let failed = failure(speakers(&audio_path, &Arc::default()).expect_err("failed"));
        assert_eq!(
            failed.safe_message,
            "Soniox transcription failed (file_download_failed)"
        );
        assert_eq!(soniox.count("DELETE /v1/transcriptions/job-1"), 1);
        assert_eq!(soniox.count("DELETE /v1/files/file-1"), 1);

        let soniox = StandIn::start(|asked, _| match asked.what.as_str() {
            "POST /v1/files" => (201, stand_in::file()),
            "POST /v1/transcriptions" => stand_in::error(402, "organization_balance_exhausted"),
            _ => (204, Value::Null),
        });
        let failed = failure(speakers(&audio_path, &Arc::default()).expect_err("failed"));
        assert_eq!(failed.category, FailureCategory::BillingLimit);
        assert!(!failed.safe_message.contains("private"));
        assert_eq!(soniox.count("DELETE /v1/files/file-1"), 1);

        let soniox = StandIn::start(|_, _| stand_in::error(401, "unauthenticated"));
        let failed = failure(speakers(&audio_path, &Arc::default()).expect_err("failed"));
        assert_eq!(failed.category, FailureCategory::Authentication);
        assert_eq!(soniox.asked().len(), 1);
    }

    #[test]
    fn a_short_outage_does_not_lose_a_long_job() {
        let (_directory, audio_path) = audio_fixture();
        let soniox = StandIn::start(|asked, before| match (asked.what.as_str(), before) {
            ("POST /v1/files", _) => (201, stand_in::file()),
            ("POST /v1/transcriptions", _) => (201, stand_in::job("queued")),
            ("GET /v1/transcriptions/job-1", 0) => stand_in::error(500, "internal_error"),
            ("GET /v1/transcriptions/job-1", 1) => stand_in::error(429, "limit_exceeded"),
            ("GET /v1/transcriptions/job-1", _) => (200, stand_in::job("completed")),
            ("GET /v1/transcriptions/job-1/transcript", 0) => {
                stand_in::error(503, "service_unavailable")
            }
            ("GET /v1/transcriptions/job-1/transcript", _) => {
                (200, transcript(&[(Some("1"), 0, "Kept.")]))
            }
            _ => (204, Value::Null),
        });
        let result = speakers(&audio_path, &Arc::default()).expect("transcript");
        assert_eq!(turns(&result), [("A", 0, 100, "Kept.")]);
        assert_eq!(soniox.count("POST /v1/transcriptions"), 1);
    }

    #[test]
    fn canceling_a_slow_job_returns_at_once_and_deletes_it_later() {
        let (_directory, audio_path) = audio_fixture();
        // Soniox does not delete a job while it is processing.
        let soniox = StandIn::start(|asked, before| match (asked.what.as_str(), before) {
            ("POST /v1/files", _) => (201, stand_in::file()),
            ("POST /v1/transcriptions", _) => (201, stand_in::job("queued")),
            ("GET /v1/transcriptions/job-1", _) => (200, stand_in::job("processing")),
            ("DELETE /v1/transcriptions/job-1", 0..3) => {
                stand_in::error(409, "transcription_invalid_state")
            }
            _ => (204, Value::Null),
        });
        let cancel = Arc::new(AtomicBool::new(false));
        let result = thread::scope(|scope| {
            let canceling = cancel.clone();
            let soniox = &soniox;
            scope.spawn(move || {
                soniox.wait_for("GET /v1/transcriptions/job-1", 3);
                canceling.store(true, Ordering::Release);
            });
            speakers(&audio_path, &cancel)
        });
        assert_eq!(
            failure(result.expect_err("canceled")).category,
            FailureCategory::Cancelled
        );
        soniox.wait_for("DELETE /v1/transcriptions/job-1", 4);
        assert_eq!(soniox.count("DELETE /v1/files/file-1"), 1);
        assert_eq!(soniox.count("GET /v1/transcriptions/job-1/transcript"), 0);
        let polls = soniox.count("GET /v1/transcriptions/job-1");
        thread::sleep(Duration::from_millis(200));
        assert_eq!(soniox.count("DELETE /v1/transcriptions/job-1"), 4);
        assert_eq!(soniox.count("GET /v1/transcriptions/job-1"), polls);
    }

    #[test]
    fn canceling_stops_an_upload_on_a_slow_line() {
        use std::io::Read;

        let directory = tempfile::tempdir().expect("tempdir");
        let audio_path = directory.path().join("audio.m4a");
        File::create(&audio_path)
            .and_then(|file| file.set_len(200_000_000))
            .expect("audio");
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("listener");
        let address = listener.local_addr().expect("address");
        let cancel = Arc::new(AtomicBool::new(false));
        let canceling = cancel.clone();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("connection");
            let mut buffer = vec![0; 64 * 1_024];
            let mut received = 0;
            while let Ok(count @ 1..) = stream.read(&mut buffer) {
                received += count;
                if received > 1_000_000 {
                    canceling.store(true, Ordering::Release);
                }
                thread::sleep(Duration::from_millis(2));
            }
            received
        });
        let _soniox = StandIn::at(&format!("http://{address}/v1"));

        let error = speakers(&audio_path, &cancel).expect_err("canceled");

        assert_eq!(failure(error).category, FailureCategory::Cancelled);
        let received = server.join().expect("server");
        assert!(received < 100_000_000, "{received} bytes were still sent");
    }

    #[test]
    fn a_large_upload_gets_the_time_a_slow_line_needs() {
        // One hour at the default bitrate.
        assert_eq!(upload_timeout(43_200_000), Duration::from_secs(55 + 691));
        assert_eq!(upload_timeout(1_000), SONIOX_REQUEST_TIMEOUT);
    }

    #[test]
    fn a_recording_over_the_limit_is_refused_before_the_upload() {
        let (_directory, audio_path) = audio_fixture();
        let soniox = StandIn::start(|_, _| (500, Value::Null));
        let key = TranscriptionCredentials::new(None, None, Some("key".into()));
        let error = SonioxAsyncClient::new(key)
            .expect("client")
            .transcribe_speakers(
                &audio_path,
                300 * 60 * 1_000 + 1,
                &[],
                &DictionaryContext::default(),
                &Arc::default(),
            )
            .expect_err("too long");
        assert_eq!(
            failure(error).safe_message,
            "Soniox labels speakers in recordings of up to 5 hours. Start over without speaker \
             labels to transcribe this one."
        );
        assert!(soniox.asked().is_empty());
    }
}
