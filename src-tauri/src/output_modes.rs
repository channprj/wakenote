//! Output modes: how a language model rewrites what was said.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::app_language::{Language, Words};
use crate::dictation::dictation_shortcuts_overlap;
use crate::settings::{AppSettings, SettingsPatch, default_mode_cycle_shortcut};

/// Types the words as they were said, without a language model.
pub const AS_SPOKEN_MODE: &str = "standard";
pub const PROMPT_MODE: &str = "prompt";
/// Takes fillers and repetition away, and leaves the wording alone.
pub const CLEAN_MODE: &str = "clean";
/// The one custom style that writing styles had.
const LEGACY_CUSTOM_MODE: &str = "custom";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutputMode {
    pub id: String,
    pub name: String,
    pub prompt: String,
}

/// Id, name in each language and default prompt, in the default order. Ids match
/// the prompt files, which the settings screen reads too.
const BUILT_IN_MODES: [(&str, Words, &str); 10] = [
    (AS_SPOKEN_MODE, ["As spoken", "말한 그대로"], ""),
    (
        CLEAN_MODE,
        ["Clean up", "다듬기"],
        include_str!("../../src/assets/modes/clean.txt"),
    ),
    (
        "business",
        ["Business", "비즈니스"],
        include_str!("../../src/assets/modes/business.txt"),
    ),
    (
        "casual",
        ["Casual", "편하게"],
        include_str!("../../src/assets/modes/casual.txt"),
    ),
    (
        "friend",
        ["Friend", "친구에게"],
        include_str!("../../src/assets/modes/friend.txt"),
    ),
    (
        PROMPT_MODE,
        ["Prompt", "프롬프트"],
        include_str!("../../src/assets/modes/prompt.txt"),
    ),
    (
        "writing",
        ["Writing", "글쓰기"],
        include_str!("../../src/assets/modes/writing.txt"),
    ),
    (
        "concise",
        ["Concise", "간결하게"],
        include_str!("../../src/assets/modes/concise.txt"),
    ),
    (
        "unslop",
        ["Unslop", "AI 말투 빼기"],
        include_str!("../../src/assets/modes/unslop.txt"),
    ),
    (
        "robot",
        ["Robot", "로봇"],
        include_str!("../../src/assets/modes/robot.txt"),
    ),
];

fn default_prompt(id: &str) -> Option<&'static str> {
    BUILT_IN_MODES
        .iter()
        .find(|(built_in, ..)| *built_in == id)
        .map(|(_, _, prompt)| prompt.trim())
}

impl OutputMode {
    /// The name to show. A mode the user made has the same one in every language.
    pub fn shown_name(&self, language: Language) -> &str {
        BUILT_IN_MODES
            .iter()
            .find(|(built_in, ..)| *built_in == self.id)
            .map_or(&self.name, |(_, name, _)| language.pick(*name))
    }
}

impl AppSettings {
    /// Every mode with the user's edits, in the order the user arranged. A mode
    /// the order does not name, such as a new one, comes last.
    pub fn output_modes(&self) -> Vec<OutputMode> {
        let mut modes = BUILT_IN_MODES
            .iter()
            .map(|(id, [name, _], prompt)| OutputMode {
                id: (*id).into(),
                name: (*name).into(),
                prompt: self
                    .mode_prompts
                    .get(*id)
                    .map_or_else(|| prompt.trim().into(), Clone::clone),
            })
            .chain(self.custom_modes.iter().cloned())
            .collect::<Vec<_>>();
        modes.sort_by_key(|mode| {
            self.mode_order
                .iter()
                .position(|id| *id == mode.id)
                .unwrap_or(usize::MAX)
        });
        modes
    }

    /// `None` when nothing is rewritten, and for a mode that has been deleted.
    pub fn output_mode(&self, id: &str) -> Option<OutputMode> {
        self.output_modes()
            .into_iter()
            .find(|mode| mode.id == id && id != AS_SPOKEN_MODE)
    }

    /// The mode this dictation is rewritten in. The Enhanced Prompt shortcut
    /// uses the Prompt mode, whichever mode is selected.
    pub fn dictation_output_mode(&self) -> Option<OutputMode> {
        self.output_mode(if self.dictation_enhance_prompt {
            PROMPT_MODE
        } else {
            &self.dictation_mode
        })
    }

    /// Whether the user wrote this mode's prompt, in a mode of their own or by
    /// editing a built-in one.
    pub fn has_written_instructions(&self, id: &str) -> bool {
        self.mode_prompts.contains_key(id) || self.custom_modes.iter().any(|mode| mode.id == id)
    }

    pub fn output_mode_name(&self, id: &str) -> String {
        self.output_mode(id)
            .map_or_else(|| BUILT_IN_MODES[0].1[0].into(), |mode| mode.name)
    }

    /// The mode after the selected dictation mode, back to the first at the end.
    pub fn next_output_mode(&self) -> String {
        let modes = self.output_modes();
        let current = modes
            .iter()
            .position(|mode| mode.id == self.dictation_mode)
            .unwrap_or_default();
        modes[(current + 1) % modes.len()].id.clone()
    }

    /// Nobody chose the default shortcut, so it gives way to the keys the user
    /// dictates with instead of making them unavailable.
    pub(crate) fn yield_default_cycle_shortcut(&mut self) {
        let shortcut = default_mode_cycle_shortcut();
        let taken = [
            &self.dictation_shortcut,
            &self.dictation_toggle_shortcut,
            &self.enhance_prompt_shortcut,
        ]
        .into_iter()
        .any(|used| dictation_shortcuts_overlap(&shortcut, used).unwrap_or(false));
        if taken && self.mode_cycle_shortcut == shortcut {
            self.mode_cycle_shortcut.clear();
        }
    }

    /// Keeps only modes that exist, and only prompts that differ from the
    /// default, so that a better default reaches everyone who did not edit it.
    pub(crate) fn normalize_output_modes(&mut self) {
        let mut ids = BUILT_IN_MODES
            .iter()
            .map(|(id, ..)| (*id).to_string())
            .collect::<Vec<_>>();
        self.custom_modes.retain_mut(|mode| {
            mode.id = mode.id.trim().into();
            mode.name = mode.name.trim().into();
            mode.prompt = mode.prompt.trim().into();
            if mode.id.is_empty() || ids.contains(&mode.id) {
                return false;
            }
            if mode.name.is_empty() {
                mode.name = "New mode".into();
            }
            ids.push(mode.id.clone());
            true
        });
        self.mode_prompts = std::mem::take(&mut self.mode_prompts)
            .into_iter()
            .map(|(id, prompt)| (id, prompt.trim().to_string()))
            .filter(|(id, prompt)| {
                !prompt.is_empty()
                    && default_prompt(id)
                        .is_some_and(|default| !default.is_empty() && default != prompt)
            })
            .collect();
        self.mode_order.retain(|id| ids.contains(id));
        self.mode_shortcuts
            .retain(|id, shortcut| ids.contains(id) && !shortcut.trim().is_empty());
        for selected in [&mut self.dictation_mode, &mut self.transcription_mode] {
            if !ids.contains(selected) {
                *selected = AS_SPOKEN_MODE.into();
            }
        }
    }
}

/// SHA-256 of the default Enhanced Prompt instructions that settings stored
/// whether or not the user edited them.
const LEGACY_PROMPT_DEFAULTS: [&str; 2] = [
    "53360a9eee67a4d2445826f73018f4da89da96aef375f55bc9b3be2a39ed3c7e",
    "5eea6109813c3bfdb3524d3716b256bbd559872fbad3471d05a41f2560ca1a92",
];

/// Moves saved writing styles to the modes that do the same.
pub(crate) fn migrate_writing_styles(saved: &Value, patch: &mut SettingsPatch) {
    if patch.dictation_mode.is_some() {
        return;
    }
    let text = |key: &str| {
        saved
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim()
            .to_string()
    };
    let flag = |key: &str| saved.get(key).and_then(Value::as_bool);

    let instructions = text("dictation_custom_instructions");
    let style = text("dictation_style");
    let mode = match style.as_str() {
        "formal" => "business",
        "custom" if !instructions.is_empty() => LEGACY_CUSTOM_MODE,
        "writing" | "prompt" | "concise" | "casual" => &style,
        _ => CLEAN_MODE,
    };
    let selected = |on: bool| Some(if on { mode } else { AS_SPOKEN_MODE }.to_string());
    // The oldest versions had no switch: choosing a style was the opt-in.
    let edits_dictation = flag("dictation_post_processing_enabled").unwrap_or(
        !matches!(style.as_str(), "" | "off") || flag("dictation_natural_wording") == Some(true),
    );
    patch.dictation_mode = selected(edits_dictation);
    patch.transcription_mode =
        selected(flag("transcription_post_processing_enabled").unwrap_or_default());
    if !instructions.is_empty() {
        patch.custom_modes = Some(vec![OutputMode {
            id: LEGACY_CUSTOM_MODE.into(),
            name: "Custom".into(),
            prompt: instructions,
        }]);
    }
    let prompt = text("enhance_prompt_system_prompt");
    let digest = Sha256::digest(prompt.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    if !prompt.is_empty() && !LEGACY_PROMPT_DEFAULTS.contains(&digest.as_str()) {
        patch.mode_prompts = Some(BTreeMap::from([(PROMPT_MODE.into(), prompt)]));
    }
}
