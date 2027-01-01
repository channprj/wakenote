//! The language of what macOS draws for the app: its menus and the permission
//! panel. `src/i18n` translates everything in the web view.

use crate::settings::AppLanguage;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Language {
    English,
    Korean,
}

/// A text in English and in Korean.
pub type Words = [&'static str; 2];

impl Language {
    pub fn pick<T>(self, [english, korean]: [T; 2]) -> T {
        match self {
            Self::English => english,
            Self::Korean => korean,
        }
    }

    /// The same rule as `resolveLanguage` in `src/i18n`.
    fn of_tag(tag: &str) -> Self {
        if tag.to_ascii_lowercase().starts_with("ko") {
            Self::Korean
        } else {
            Self::English
        }
    }

    /// The first language in System Settings. macOS hands a new one only to apps
    /// that start after the change.
    #[cfg(target_os = "macos")]
    pub fn of_system() -> Self {
        static SYSTEM: std::sync::OnceLock<Language> = std::sync::OnceLock::new();
        *SYSTEM.get_or_init(|| {
            objc2_foundation::NSLocale::preferredLanguages()
                .firstObject()
                .map_or(Self::English, |tag| Self::of_tag(&tag.to_string()))
        })
    }

    #[cfg(windows)]
    pub fn of_system() -> Self {
        static SYSTEM: std::sync::OnceLock<Language> = std::sync::OnceLock::new();
        *SYSTEM.get_or_init(|| {
            let mut buffer = [0u16; 85];
            let written = unsafe {
                windows::Win32::Globalization::GetUserDefaultLocaleName(&mut buffer)
            };
            if written > 1 {
                let tag = String::from_utf16_lossy(&buffer[..(written as usize - 1)]);
                return Self::of_tag(&tag);
            }
            Self::English
        })
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    pub fn of_system() -> Self {
        Self::of_tag(&std::env::var("LANG").unwrap_or_default())
    }
}

impl From<AppLanguage> for Language {
    fn from(setting: AppLanguage) -> Self {
        match setting {
            AppLanguage::System => Self::of_system(),
            AppLanguage::En => Self::English,
            AppLanguage::Ko => Self::Korean,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_korean_language_tags_choose_korean() {
        for (tag, language) in [
            ("ko", Language::Korean),
            ("ko-KR", Language::Korean),
            ("KO_kr.UTF-8", Language::Korean),
            ("en-KR", Language::English),
            ("ja-JP", Language::English),
            ("", Language::English),
        ] {
            assert_eq!(Language::of_tag(tag), language, "{tag}");
        }
    }

    #[test]
    fn a_chosen_language_ignores_the_mac() {
        assert_eq!(Language::from(AppLanguage::En), Language::English);
        assert_eq!(Language::from(AppLanguage::Ko), Language::Korean);
        assert_eq!(Language::from(AppLanguage::System), Language::of_system());
    }
}
