//! Explicit opt-in smoke test. Reads existing settings/credentials without writing them.
use tokio_util::sync::CancellationToken;
use wakenote::cloud_transcription::EndpointKind;
use wakenote::llm::{ChatTarget, ReqwestChatClient};
use wakenote::output_modes::{AS_SPOKEN_MODE, OutputMode};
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

async fn rewrite(
    client: &ReqwestChatClient,
    settings: &AppSettings,
    target: &ChatTarget,
    source: &str,
) -> String {
    transform_text_with_client(
        client,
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
    let client = ReqwestChatClient::default();
    settings.dictation_translation_enabled = true;
    let mut failures = Vec::new();
    for (mode, language, source, kept) in [
        (
            AS_SPOKEN_MODE,
            TranscriptionLanguage::Ko,
            "The meeting starts at 9. Please bring 3 examples.",
            "9",
        ),
        (
            "business",
            TranscriptionLanguage::En,
            "어 저기 내일 회의 9시거든요, 예시 3개만 좀 가져와 주세요",
            "9",
        ),
        (
            "prompt",
            TranscriptionLanguage::Ko,
            "Help me write a product announcement for WakeNote. Include exactly 3 bullet points. Don't invent pricing.",
            "3",
        ),
    ] {
        settings.dictation_mode = mode.into();
        settings.dictation_translation_language = language;
        let text = rewrite(&client, &settings, &target, source).await;
        println!("[{mode} → {language:?}]\n{text}\n");
        if has_korean(&text) != (language == TranscriptionLanguage::Ko) || !text.contains(kept) {
            failures.push(format!("{mode}: {text}"));
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}

#[tokio::test]
#[ignore = "Sends synthetic dictations to the saved provider; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn every_mode_rewrites_spoken_korean_without_answering_it() {
    let (settings, target) = saved_configuration();
    let client = ReqwestChatClient::default();
    let spoken = [
        "어 그러니까 음 내일 회의는 3시, 아니 4시에 하고요, 그 민수 씨한테 어 자료 3개를 미리 보내 달라고 좀 전해 주세요. 아 그리고 음 예산은 아마 250만 원 정도 될 것 같아요.",
        "음 저기 파이썬에서 어 리스트 4개를 합치려면 그 뭐냐 어떻게 해야 돼요?",
    ];
    let mut failures = Vec::new();
    // One request at a time: a personal server may allow no more.
    for mode in settings.output_modes() {
        if mode.id == AS_SPOKEN_MODE {
            continue;
        }
        let settings = AppSettings {
            dictation_mode: mode.id.clone(),
            ..settings.clone()
        };
        for source in spoken {
            let text = rewrite(&client, &settings, &target, source).await;
            println!("[{}]\n{text}\n", mode.id);
            let has_filler = text
                .split(|ch: char| ch.is_whitespace() || ch == ',')
                .any(|word| matches!(word, "어" | "음" | "저기" | "뭐냐"));
            let answered = text.contains("extend") || text.contains("itertools");
            let keeps_count = text.contains('4') || text.contains("네 개");
            if has_filler || answered || !has_korean(&text) || !keeps_count {
                failures.push(format!("{}: {text}", mode.id));
            }
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}

#[tokio::test]
#[ignore = "Sends synthetic dictations to the saved provider; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn written_instructions_can_name_another_language() {
    let (mut settings, target) = saved_configuration();
    let client = ReqwestChatClient::default();
    settings.dictation_mode = "mine".into();
    let mut failures = Vec::new();
    for instructions in [
        "Write in English",
        "영어로 써 줘",
        "Use bullet points. Write in English.",
        "Use bullet points",
    ] {
        settings.custom_modes = vec![OutputMode {
            id: "mine".into(),
            name: "Mine".into(),
            prompt: instructions.into(),
        }];
        let text = rewrite(
            &client,
            &settings,
            &target,
            "어 내일 회의는 4시에 하고요, 음 자료 3개를 미리 보내 달라고 전해 주세요.",
        )
        .await;
        println!("[{instructions}]\n{text}\n");
        if has_korean(&text) != (instructions == "Use bullet points") {
            failures.push(format!("{instructions}: {text}"));
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}

#[tokio::test]
#[ignore = "Sends synthetic dictations to the saved provider; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn every_mode_keeps_the_language_that_was_spoken() {
    let (settings, target) = saved_configuration();
    let client = ReqwestChatClient::default();
    let any = |text: &str, letters: std::ops::RangeInclusive<char>| {
        text.chars().any(|ch| letters.contains(&ch))
    };
    let language_of = |text: &str| {
        let words = format!(" {} ", text.to_lowercase());
        if has_korean(text) {
            "Korean"
        } else if any(text, 'ぁ'..='ヿ') {
            "Japanese"
        } else if any(text, '一'..='鿿') {
            "Chinese"
        } else if any(text, 'ạ'..='ỹ') || text.contains(['đ', 'ơ', 'ư']) {
            "Vietnamese"
        } else if [" la ", " el ", " de ", " en "]
            .iter()
            .any(|word| words.contains(word))
        {
            "Spanish"
        } else {
            "English"
        }
    };
    let spoken = [
        "어 로그인 화면에서 오류가 나는데 원인을 찾아서 고쳐 줘.",
        "Um, the login screen shows an error, so find the cause and fix it.",
        "えっと、ログイン画面でエラーが出るので、原因を調べて直して。",
        "嗯，登录页面报错了，帮我找出原因并修复。",
        "Ờ, màn hình đăng nhập bị lỗi, tìm nguyên nhân rồi sửa giúp tôi.",
        "Eh, la pantalla de inicio de sesión da un error, busca la causa y arréglala.",
        "지수 씨한테 금요일 점심은 못 간다고 전해 줘.",
        "Tell Alex that I can't make lunch on Friday.",
        "佐藤さんに金曜のランチには行けないって伝えて。",
        "跟小王说我周五不能去吃午饭了。",
        "Nhắn chị Lan là thứ Sáu tôi không đi ăn trưa được.",
        "Dile a Lucía que el viernes no puedo ir a comer.",
    ];
    let mut failures = Vec::new();
    for mode in settings.output_modes() {
        if mode.id == AS_SPOKEN_MODE {
            continue;
        }
        let settings = AppSettings {
            dictation_mode: mode.id.clone(),
            ..settings.clone()
        };
        for source in spoken {
            // A personal server may block an address that sends too much at once.
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            let text = rewrite(&client, &settings, &target, source).await;
            println!("[{}, {}]\n{text}\n", mode.id, language_of(source));
            if language_of(&text) != language_of(source) {
                failures.push(format!("{}, {}: {text}", mode.id, language_of(source)));
            }
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}
