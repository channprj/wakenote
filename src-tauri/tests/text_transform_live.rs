//! Explicit opt-in smoke test. Reads existing settings/credentials without writing them.
use tokio_util::sync::CancellationToken;
use wakenote::cloud_transcription::EndpointKind;
use wakenote::llm::{ChatTarget, ReqwestChatClient};
use wakenote::output_modes::AS_SPOKEN_MODE;
use wakenote::persistence::AppPersistence;
use wakenote::settings::{AppSettings, ChatProvider, TranscriptionLanguage};
use wakenote::text_transform::{dictation_transform_request, transform_text_with_client};

/// The saved settings with every rewrite off, and the provider they name.
fn saved_configuration() -> (AppSettings, ChatTarget) {
    let root =
        std::env::var("WAKENOTE_TEXT_SMOKE_APP_DATA").expect("Set an explicit app-data path");
    let persistence = AppPersistence::new(root);
    let mut settings = persistence.load_settings().unwrap().unwrap_or_default();
    settings.dictation_mode = AS_SPOKEN_MODE.into();
    settings.dictation_translation_enabled = false;
    settings.dictation_enhance_prompt = false;
    let target = match settings.text_transform_provider {
        ChatProvider::OpenRouter => ChatTarget::OpenRouter(
            persistence
                .load_openrouter_api_key()
                .unwrap()
                .expect("Configure an OpenRouter key"),
        ),
        ChatProvider::Custom => ChatTarget::Custom(
            persistence
                .load_custom_endpoint(EndpointKind::Chat)
                .unwrap()
                .expect("Configure a custom chat server"),
        ),
    };
    (settings, target)
}

async fn rewrite(settings: &AppSettings, target: &ChatTarget, source: &str) -> String {
    transform_text_with_client(
        &ReqwestChatClient::default(),
        settings,
        target,
        &dictation_transform_request(settings, source).unwrap(),
        &CancellationToken::new(),
    )
    .await
    .expect("Provider transformation failed")
    .text
}

fn has_korean(text: &str) -> bool {
    text.chars().any(|ch| ('가'..='힣').contains(&ch))
}

#[tokio::test]
#[ignore = "Sends synthetic text to the saved provider; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn translates_alone_and_with_a_mode() {
    let (mut settings, target) = saved_configuration();
    settings.dictation_translation_enabled = true;
    let mut failures = Vec::new();
    for (mode, language, source) in [
        (
            AS_SPOKEN_MODE,
            TranscriptionLanguage::Ko,
            "The meeting starts at 9. Please bring 3 examples.",
        ),
        (
            "business",
            TranscriptionLanguage::En,
            "어 저기 내일 회의 9시거든요, 예시 3개만 좀 가져와 주세요",
        ),
        (
            "prompt",
            TranscriptionLanguage::Ko,
            "Help me write a product announcement for WakeNote. Include exactly 3 bullet points. Don't invent pricing.",
        ),
    ] {
        settings.dictation_mode = mode.into();
        settings.dictation_translation_language = language;
        let text = rewrite(&settings, &target, source).await;
        println!("[{mode} → {language:?}]\n{text}\n");
        if has_korean(&text) != (language == TranscriptionLanguage::Ko) || !text.contains('3') {
            failures.push(format!("{mode}: {text}"));
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}

#[tokio::test]
#[ignore = "Sends synthetic dictations to the saved provider; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn every_mode_rewrites_spoken_korean_without_answering_it() {
    let (settings, target) = saved_configuration();
    let spoken = [
        "어 그러니까 음 내일 회의는 3시, 아니 4시에 하고요, 그 민수 씨한테 어 자료 3개를 미리 보내 달라고 좀 전해 주세요. 아 그리고 음 예산은 아마 250만 원 정도 될 것 같아요.",
        "음 저기 파이썬에서 어 리스트 4개를 합치려면 그 뭐냐 어떻게 해야 돼요?",
    ];
    let mut failures = Vec::new();
    for source in spoken {
        let results = futures_util::future::join_all(
            settings
                .output_modes()
                .into_iter()
                .filter(|mode| mode.id != AS_SPOKEN_MODE)
                .map(|mode| {
                    let mut settings = settings.clone();
                    settings.dictation_mode = mode.id.clone();
                    let target = &target;
                    async move { (mode.id, rewrite(&settings, target, source).await) }
                }),
        )
        .await;
        for (mode, text) in results {
            println!("[{mode}]\n{text}\n");
            let has_filler = text
                .split(|ch: char| ch.is_whitespace() || ch == ',')
                .any(|word| matches!(word, "어" | "음" | "저기" | "뭐냐"));
            let answered = text.contains("extend") || text.contains("itertools");
            if has_filler || answered || !has_korean(&text) || !text.contains('4') {
                failures.push(format!("{mode}: {text}"));
            }
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}
