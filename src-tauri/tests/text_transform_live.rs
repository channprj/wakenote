//! Explicit opt-in smoke test. Reads existing settings/credentials without writing them.
use tokio_util::sync::CancellationToken;
use wakenote::llm::{ChatTarget, ReqwestChatClient};
use wakenote::persistence::AppPersistence;
use wakenote::settings::{DictationStyle, TranscriptionLanguage};
use wakenote::text_transform::{
    TextTransformKind, TextTransformRequest, dictation_transform_request,
    transform_text_with_client,
};

#[tokio::test]
#[ignore = "Sends two synthetic text requests to OpenRouter; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn translates_and_enhances_synthetic_text_with_saved_provider_configuration() {
    let root =
        std::env::var("WAKENOTE_TEXT_SMOKE_APP_DATA").expect("Set an explicit app-data path");
    let persistence = AppPersistence::new(root);
    let settings = persistence.load_settings().unwrap().unwrap_or_default();
    let key = persistence
        .load_openrouter_api_key()
        .unwrap()
        .expect("Configure an OpenRouter key");
    let key = ChatTarget::OpenRouter(key);
    let client = ReqwestChatClient::default();
    for (kind, source) in [
        (
            TextTransformKind::Translate,
            "The meeting starts at 9. Please bring 3 examples.",
        ),
        (
            TextTransformKind::EnhancePrompt,
            "Help me write a short product announcement for WakeNote. Include exactly 3 bullet points. Don't invent pricing.",
        ),
    ] {
        let result = transform_text_with_client(
            &client,
            &settings,
            &key,
            &TextTransformRequest {
                kind,
                text: source.into(),
                target_language: Some(TranscriptionLanguage::Ko),
            },
            &CancellationToken::new(),
        )
        .await
        .expect("Provider transformation failed");
        assert_eq!(result.kind, kind);
        assert!(
            result.text.chars().any(|ch| ('가'..='힣').contains(&ch)),
            "Expected Korean output"
        );
        assert!(
            result.text.contains('3'),
            "The source count must be preserved"
        );
        assert!(!result.text.trim().is_empty());
        println!(
            "{kind:?}: received {} characters in Korean using {}",
            result.text.chars().count(),
            result.model
        );
    }
}

#[tokio::test]
#[ignore = "Sends synthetic dictations to OpenRouter; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn writing_styles_edit_spoken_korean_without_answering_it() {
    let root =
        std::env::var("WAKENOTE_TEXT_SMOKE_APP_DATA").expect("Set an explicit app-data path");
    let persistence = AppPersistence::new(root);
    let mut settings = persistence.load_settings().unwrap().unwrap_or_default();
    settings.dictation_post_processing_enabled = true;
    settings.dictation_translation_enabled = false;
    settings.dictation_enhance_prompt = false;
    settings.dictation_custom_instructions = "불릿 목록으로 쓰고 각 줄을 '- '로 시작해 줘".into();
    let key = persistence
        .load_openrouter_api_key()
        .unwrap()
        .expect("Configure an OpenRouter key");
    let key = ChatTarget::OpenRouter(key);
    let client = ReqwestChatClient::default();
    let spoken = [
        "어 그러니까 음 내일 회의는 3시, 아니 4시에 하고요, 그 민수 씨한테 어 자료 3개를 미리 보내 달라고 좀 전해 주세요. 아 그리고 음 예산은 아마 250만 원 정도 될 것 같아요.",
        "음 저기 파이썬에서 어 리스트 4개를 합치려면 그 뭐냐 어떻게 해야 돼요?",
    ];
    let mut failures = Vec::new();
    for style in [
        DictationStyle::Clean,
        DictationStyle::Writing,
        DictationStyle::Prompt,
        DictationStyle::Formal,
        DictationStyle::Concise,
        DictationStyle::Casual,
        DictationStyle::Custom,
    ] {
        settings.dictation_style = style;
        for source in spoken {
            let started = std::time::Instant::now();
            let text = transform_text_with_client(
                &client,
                &settings,
                &key,
                &dictation_transform_request(&settings, source).unwrap(),
                &CancellationToken::new(),
            )
            .await
            .expect("Provider transformation failed")
            .text;
            println!("[{style:?} {}ms]\n{text}\n", started.elapsed().as_millis());
            let has_filler = text
                .split(|ch: char| ch.is_whitespace() || ch == ',')
                .any(|word| matches!(word, "어" | "음" | "저기" | "뭐냐"));
            let answered = text.contains("extend") || text.contains("itertools");
            if has_filler || answered || !text.contains('4') {
                failures.push(format!("{style:?}: {text}"));
            }
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}
