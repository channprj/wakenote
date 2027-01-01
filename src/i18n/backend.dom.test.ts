// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from ".";
import { backendText } from "./backend";
import { backend } from "./ko/backend";

afterEach(() => setLanguage("en"));

describe("the messages of the backend", () => {
  it("are left in English", () => {
    const message = "job 3 not found";
    expect(backendText(message)).toBe(message);
  });

  it("are shown in Korean, with their values and causes", () => {
    setLanguage("ko");
    expect(backendText("no running job")).toBe("실행 중인 작업이 없어요.");
    expect(backendText("job 3 not found")).toBe("3번 작업을 찾을 수 없어요.");
    expect(
      backendText("Could not save settings: io error: No space\nleft"),
    ).toBe("설정을 저장하지 못했어요: 파일 입출력 오류: No space\nleft");
    // The sentence around an error takes its period away.
    expect(
      backendText(
        "Nothing was recorded. Allow microphone access first. Check the microphone in Settings › Audio.",
      ),
    ).toBe(
      "녹음된 내용이 없어요. 먼저 마이크 권한을 허용해 주세요. 설정 › 오디오에서 마이크를 확인해 주세요.",
    );
    expect(
      backendText(
        "Soniox transcription failed with HTTP 500 [request a1]; fallback model tiny failed: no running job",
      ),
    ).toBe(
      "Soniox 전사에 실패했어요(HTTP 500). [요청 a1]; 대체 모델(tiny)도 실패했어요: 실행 중인 작업이 없어요.",
    );
  });

  it("stay as they are when unknown", () => {
    setLanguage("ko");
    for (const text of ["upstream said: no", "Invalid input.", ""]) {
      expect(backendText(text)).toBe(text);
    }
  });

  it("each find their own entry", () => {
    setLanguage("ko");
    const sample = (text: string) =>
      text.replace(/\{(\w+)\}/g, (_, name) =>
        name === "status" || name === "line" ? "7" : `<${name}>`,
      );
    const wrong = Object.entries(backend)
      .map(([english, korean]) => [sample(english), sample(korean)])
      .filter(([english, korean]) => backendText(english) !== korean);
    expect(wrong).toEqual([]);
  });
});
