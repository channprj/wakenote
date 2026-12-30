use wakenote::output_modes::{AS_SPOKEN_MODE, OutputMode, PROMPT_MODE};
use wakenote::settings::{AppSettings, SettingsPatch};

fn custom(id: &str, name: &str) -> OutputMode {
    OutputMode {
        id: id.into(),
        name: name.into(),
        prompt: "Do it".into(),
    }
}

fn ids(settings: &AppSettings) -> Vec<String> {
    settings
        .output_modes()
        .into_iter()
        .map(|mode| mode.id)
        .collect()
}

#[test]
fn a_new_mode_comes_after_the_order_the_user_arranged() {
    let mut settings = AppSettings::default();
    assert_eq!(ids(&settings)[..3], [AS_SPOKEN_MODE, "clean", "business"]);
    settings.apply_patch(SettingsPatch {
        custom_modes: Some(vec![custom("mine", "Mine")]),
        mode_order: Some(vec!["robot".into(), "gone".into(), AS_SPOKEN_MODE.into()]),
        ..Default::default()
    });
    let ordered = ids(&settings);
    assert_eq!(ordered[..3], ["robot", AS_SPOKEN_MODE, "clean"]);
    assert_eq!(ordered.last().unwrap(), "mine");
    assert_eq!(ordered.len(), 11);
    assert_eq!(settings.mode_order, ["robot", AS_SPOKEN_MODE]);
}

#[test]
fn next_mode_follows_the_order_and_wraps() {
    let mut settings = AppSettings::default();
    let mut visited = Vec::new();
    for _ in 0..settings.output_modes().len() {
        settings.dictation_mode = settings.next_output_mode();
        visited.push(settings.dictation_mode.clone());
    }
    assert_eq!(visited[0], "clean");
    assert_eq!(visited.last().unwrap(), AS_SPOKEN_MODE);
    visited.rotate_right(1);
    assert_eq!(visited, ids(&settings));
}

#[test]
fn as_spoken_and_deleted_modes_rewrite_nothing() {
    let mut settings = AppSettings::default();
    settings.apply_patch(SettingsPatch {
        custom_modes: Some(vec![custom("mine", "Mine")]),
        mode_shortcuts: Some([("mine".to_string(), "ctrl+alt+1".to_string())].into()),
        dictation_mode: Some("mine".into()),
        transcription_mode: Some("mine".into()),
        ..Default::default()
    });
    assert_eq!(settings.output_mode_name("mine"), "Mine");
    settings.apply_patch(SettingsPatch {
        custom_modes: Some(Vec::new()),
        ..Default::default()
    });
    assert_eq!(settings.dictation_mode, AS_SPOKEN_MODE);
    assert_eq!(settings.transcription_mode, AS_SPOKEN_MODE);
    assert!(settings.mode_shortcuts.is_empty());
    assert_eq!(settings.output_mode(AS_SPOKEN_MODE), None);
    assert_eq!(settings.output_mode("mine"), None);
    assert_eq!(settings.output_mode_name("mine"), "As spoken");
}

#[test]
fn only_real_edits_to_a_prompt_are_kept() {
    let mut settings = AppSettings::default();
    let default = settings.output_mode(PROMPT_MODE).unwrap().prompt;
    settings.apply_patch(SettingsPatch {
        mode_prompts: Some(
            [
                (PROMPT_MODE, format!("\n{default}\n")),
                ("business", "  Mine  ".into()),
                ("robot", "   ".into()),
                (AS_SPOKEN_MODE, "Rewrite anyway".into()),
                ("gone", "Nothing".into()),
            ]
            .map(|(id, prompt)| (id.to_string(), prompt))
            .into(),
        ),
        ..Default::default()
    });
    assert_eq!(
        settings.mode_prompts,
        [("business".to_string(), "Mine".to_string())].into()
    );
    assert_eq!(settings.output_mode("business").unwrap().prompt, "Mine");
    assert_eq!(settings.output_mode(PROMPT_MODE).unwrap().prompt, default);
}

#[test]
fn custom_modes_need_their_own_id_and_a_name() {
    let mut settings = AppSettings::default();
    settings.apply_patch(SettingsPatch {
        custom_modes: Some(vec![
            custom("robot", "Shadows a built-in mode"),
            custom("", "No id"),
            custom("mine", "  "),
            custom("mine", "Duplicate"),
        ]),
        ..Default::default()
    });
    assert_eq!(settings.custom_modes, [custom("mine", "New mode")]);
}
