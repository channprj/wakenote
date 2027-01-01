import { currentLanguage, type Shown, translate, verbatim } from ".";
import { backend } from "./ko/backend";

interface Template {
  text: string;
  names: string[];
  pattern: RegExp;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The ones with the most words of their own first, as the closest match. */
const TEMPLATES: readonly Template[] = Object.keys(backend)
  .filter((text) => text.includes("{"))
  .map((text) => {
    const [first, ...rest] = text.split(/\{(\w+)\}/);
    const names = rest.filter((_, index) => index % 2 === 0);
    const words = [first, ...rest.filter((_, index) => index % 2 === 1)];
    return {
      text,
      names,
      pattern: new RegExp(`^${words.map(escape).join("(.+?)")}$`, "s"),
      length: words.join("").length,
    };
  })
  .sort((left, right) => right.length - left.length);

/**
 * A message of the backend, which writes English into errors and saved jobs.
 * Code compares these messages, so they are translated only where they are
 * shown. An unknown one, such as the answer of a provider, stays as it is.
 */
export function backendText(message: string): Shown {
  if (currentLanguage() === "en") return verbatim(message);
  const whole = translate(message);
  if (whole !== message) return whole;
  for (const { text, names, pattern } of TEMPLATES) {
    const found = pattern.exec(message);
    if (!found) continue;
    // One message often ends with another, the cause.
    return translate(
      text,
      Object.fromEntries(
        names.map((name, index) => [name, backendText(found[index + 1])]),
      ),
    );
  }
  return verbatim(message);
}
