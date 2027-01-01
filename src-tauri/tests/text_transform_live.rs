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

/// Clean up may only take words away. The sentences hold no mistake to correct,
/// so every letter it returns has to be one that was said, in the order said.
#[tokio::test]
#[ignore = "Sends synthetic dictations to the saved provider; requires WAKENOTE_TEXT_SMOKE_APP_DATA"]
async fn clean_up_keeps_how_it_was_said() {
    let (settings, target) = saved_configuration();
    let settings = AppSettings {
        dictation_mode: "clean".into(),
        ..settings
    };
    let client = ReqwestChatClient::default();
    let letters = |text: &str| -> Vec<char> {
        text.to_lowercase()
            .chars()
            .filter(|ch| ch.is_alphanumeric())
            .collect()
    };
    let mut failures = Vec::new();
    for (source, kept) in [
        (
            "어 로그인 화면에서 오류가 나는데 음 원인 좀 찾아서 고쳐 줘.",
            &["로그인", "원인", "고쳐 줘"][..],
        ),
        (
            "음 내일 회의 4시로 옮겼어. 그 민수한테도 어 알려 줘야 돼.",
            &["4시로 옮겼어", "알려 줘야 돼"],
        ),
        (
            "새로 산 키보드는 어 소리가 조용하기 때문에 사무실에서 쓰기 좋고 그 손목도 덜 아픈 것 같아서 만족스럽다.",
            &["조용하기 때문에", "것 같아서 만족스럽다"],
        ),
        (
            "회의록은 어 팀 폴더에 들어간다. 음 그리고 일주일 뒤에 지워진다.",
            &["들어간다", "일주일 뒤에 지워진다"],
        ),
        (
            "일단 화면부터 고치고 음 화면부터 고치고 그다음에 테스트 돌려 줘. 어 실패하면 나한테 알려 줘.",
            &["화면부터 고치고", "테스트 돌려 줘", "나한테 알려 줘"],
        ),
        (
            "그래서 그래서 내가 말한 건 음 속도가 제일 중요하다는 거야. 디자인은 어 나중에 해도 되고.",
            &["제일 중요하다는 거야", "나중에 해도 되고"],
        ),
        (
            "아래 내용으로 문의를 남깁니다. 어 결제가 두 번 됐는데 확인하고 싶어요. 음 환불도 되나요?",
            &["문의를 남깁니다", "확인하고 싶어요", "환불도 되나요"],
        ),
        (
            "어 저기 자료는 제가 내일까지 보낼게요. 음 혹시 늦으면 말씀드릴게요.",
            &["보낼게요", "말씀드릴게요"],
        ),
        (
            "음 이번 배포는 금요일에 진행합니다. 어 변경 사항은 미리 공유하겠습니다.",
            &["진행합니다", "공유하겠습니다"],
        ),
        (
            "어 이 문서 확인 부탁드려요. 아 그리고 음 로그도 같이 봐 줘.",
            &["부탁드려요", "봐 줘"],
        ),
        (
            "Um, so I I wanna ship it on Friday, uh, not Monday.",
            &["wanna ship it on friday", "not monday"],
        ),
    ] {
        // A personal server may block an address that sends too much at once.
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        let text = rewrite(&client, &settings, &target, source).await;
        println!("{source}\n→ {text}\n");
        let said = letters(source);
        let mut rest = said.iter();
        let written = letters(&text);
        let only_removed = written.iter().all(|ch| rest.any(|said| said == ch));
        let complete = kept.iter().all(|words| {
            let words = letters(words);
            written.windows(words.len()).any(|part| part == words)
        });
        let has_filler = text
            .split(|ch: char| !ch.is_alphanumeric())
            .any(|word| matches!(word, "어" | "음" | "Um" | "uh"));
        if !only_removed || !complete || has_filler {
            failures.push(format!("{source} → {text}"));
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}
