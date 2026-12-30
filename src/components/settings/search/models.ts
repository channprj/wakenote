import type { SettingEntry } from ".";

export const modelsEntries: readonly SettingEntry[] = [
  {
    label: "Transcription model",
    keywords:
      "whisper parakeet qwen soniox openai download delete local cloud engine 모델 전사 다운로드 삭제 tiny asr built-in included 내장 기본",
  },
  {
    label: "Fallback model",
    keywords:
      "fallback backup replace offline server down unreachable budget limit 대체 모델 폴백 비상 한도 서버 오류",
  },
  {
    label: "Meeting model",
    keywords:
      "회의 미팅 전사 모델 화자 분리 speaker labels diarization transcription default",
  },
  {
    label: "Transcription language",
    keywords: "korean english japanese chinese 언어 한국어 영어",
  },
  {
    label: "Transcription language hints",
    keywords: "soniox tiny asr multiple expected languages 언어 힌트 여러 언어",
  },
  {
    label: "Translate transcripts",
    keywords: "translation 번역",
  },
  {
    label: "Transcripts translation language",
    keywords:
      "target 번역 언어 english korean japanese chinese 한국어 영어 일본어",
  },
  {
    label: "Transcript mode",
    keywords: "output mode edit clean up ai 출력 모드 프롬프트 자동 편집 교정",
  },
  {
    label: "Hide low-confidence transcripts",
    keywords: "noise hallucination filter 신뢰도 잡음 background 소음",
  },
  {
    label: "Cloud usage",
    keywords:
      "cost price pricing spending spent money bill billing invoice budget limit 비용 요금 사용량 청구 지출 한도",
  },
  {
    label: "Streaming",
    keywords: "realtime live partial 실시간",
  },
  {
    label: "Model folder",
    keywords: "directory location path 모델 폴더 위치",
  },
];
