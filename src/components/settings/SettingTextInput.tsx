import { RotateCcwIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/hooks/use-app-snapshot";
import { t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { isComposingKey } from "@/lib/composition";
import { type Content, type Label, SettingRow } from "./settings-controls";

/**
 * One line of text saved with Enter or by leaving the field. Escape puts the
 * saved value back, and a failed save keeps the draft beside its error.
 */
export function SettingTextInput({
  label,
  description,
  value,
  defaultValue,
  placeholder,
  allowEmpty = false,
  action,
  onSave,
}: {
  label: Label;
  description?: Content;
  value: string;
  /** Offers a reset while another value is saved. */
  defaultValue?: string;
  placeholder?: Label;
  allowEmpty?: boolean;
  action?: ReactNode;
  onSave: (value: string) => void | Promise<void>;
}) {
  const id = useId();
  // null follows the saved value, so polling never overwrites typing.
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const saving = useRef<string | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const commit = async (next: string) => {
    const text = next.trim();
    // Enter saves, and leaving the field right after must not save it again.
    if (text === saving.current) return;
    if (text === value || (!text && !allowEmpty)) {
      setDraft(null);
      setError(null);
      return;
    }
    setDraft(text);
    setError(null);
    saving.current = text;
    try {
      await onSave(text);
      if (mounted.current) {
        // Text typed while saving is a newer draft and stays.
        setDraft((current) => (current === text ? null : current));
      }
    } catch (caught) {
      if (mounted.current) setError(errorMessage(caught));
    } finally {
      if (saving.current === text) saving.current = null;
    }
  };

  return (
    <SettingRow
      label={label}
      htmlFor={id}
      description={
        error ? (
          <span role="alert" className="text-destructive">
            {backendText(error)}
          </span>
        ) : (
          description
        )
      }
      className="max-[900px]:flex-col max-[900px]:items-stretch max-[900px]:*:max-w-full"
    >
      {defaultValue !== undefined && value !== defaultValue ? (
        <IconButton
          label={t("Reset {label} to default", { label: translate(label) })}
          onClick={() => void commit(defaultValue)}
        >
          <RotateCcwIcon />
        </IconButton>
      ) : null}
      <Input
        id={id}
        value={draft ?? value}
        title={draft ?? value}
        placeholder={placeholder && translate(placeholder)}
        aria-invalid={error !== null}
        autoComplete="off"
        spellCheck={false}
        className="w-64 max-[900px]:flex-1"
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          if (draft !== null) void commit(draft);
        }}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Enter") {
            void commit(draft ?? value);
          } else if (event.key === "Escape" && draft !== null) {
            event.stopPropagation();
            setDraft(null);
            setError(null);
          }
        }}
      />
      {action}
    </SettingRow>
  );
}
