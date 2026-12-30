import type { SettingEntry } from ".";

export const integrationsEntries: readonly SettingEntry[] = [
  {
    label: "OpenRouter",
    keywords: "api key provider llm qwen 키 연결",
  },
  {
    label: "OpenAI",
    keywords: "api key provider gpt transcribe 키 연결",
  },
  {
    label: "Soniox",
    keywords: "api key provider 키 연결",
  },
  {
    label: "OpenAI-compatible speech server",
    keywords:
      "custom endpoint base url transcription 전사 서버 own my self-hosted 내 자체",
  },
  {
    label: "OpenAI-compatible chat server",
    keywords:
      "custom endpoint base url llm ollama 채팅 서버 own my self-hosted 내 자체",
  },
  {
    label: "Text processing provider",
    keywords: "openrouter llm chat server 텍스트 처리",
  },
  {
    label: "Text processing model",
    keywords: "translation prompt openrouter llm 번역 모델",
    fallback: "Text processing provider",
  },
  {
    label: "Summary provider",
    keywords: "report 요약",
  },
  {
    label: "Detailed report provider",
    keywords: "report 보고서",
  },
  {
    label: "OpenRouter report model",
    keywords: "llm summary 요약 보고서 모델",
    fallback: "Summary provider",
  },
  {
    label: "Maximum report passes",
    keywords: "rounds agent iterations loop revisions 반복",
  },
  {
    label: "Summary prompt",
    keywords: "template instructions 요약 프롬프트",
  },
  {
    label: "Detailed report prompt",
    keywords: "template instructions 보고서 프롬프트",
  },
  {
    label: "Enable webhook",
    keywords: "http post slack 웹훅",
  },
  {
    label: "Endpoint URL",
    keywords: "webhook address http 웹훅 주소",
  },
  {
    label: "Payload format",
    keywords: "webhook json 웹훅 형식",
  },
  {
    label: "Automatically delete old webhook history",
    keywords: "retention 웹훅 기록 삭제",
  },
];
