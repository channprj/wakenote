import type { SettingEntry } from ".";

export const modelsEntries: readonly SettingEntry[] = [
  {
    label: "Transcription model",
    keywords:
      "whisper parakeet qwen soniox openai download delete local cloud engine 모델 전사 다운로드 삭제 tiny asr built-in included 내장 기본 음성 인식 음성인식 위스퍼 speech recognition",
  },
  {
    label: "Fallback model",
    keywords:
      "fallback backup replace offline server down unreachable budget limit 대체 모델 폴백 비상 한도 서버 오류 예비 백업 when fails",
  },
  {
    label: "Meeting model",
    keywords:
      "회의 미팅 전사 모델 화자 분리 speaker labels diarization transcription default",
  },
  {
    label: "Transcription language",
    keywords:
      "korean english japanese chinese vietnamese 언어 한국어 영어 베트남어 전사 인식 spoken",
  },
  {
    label: "Transcription language hints",
    keywords: "soniox tiny asr multiple expected languages 언어 힌트 여러 언어",
  },
  {
    label: "Translate transcripts",
    keywords: "translation 번역 전사 자동 auto",
  },
  {
    label: "Transcripts translation language",
    keywords:
      "target 번역 언어 english korean japanese chinese vietnamese 한국어 영어 일본어 베트남어",
  },
  {
    label: "Transcript output mode",
    keywords:
      "output mode edit clean up ai 모드 프롬프트 자동 편집 교정 다듬기 문장 전사 filler fillers remove post-processing",
  },
  {
    label: "Hide low-confidence transcripts",
    keywords:
      "noise hallucination filter 신뢰도 잡음 background 소음 환각 할루시네이션 엉뚱한 문장 wrong ghost",
  },
  {
    label: "Cloud usage",
    keywords:
      "cost price pricing spending spent money bill billing invoice budget limit 비용 요금 사용량 청구 지출 한도 가격 얼마",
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
