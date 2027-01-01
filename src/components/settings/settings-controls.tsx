import { ChevronRightIcon } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { FieldHelp } from "@/components/ui/FieldHelp";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useSliderDraft } from "@/hooks/use-slider-draft";
import { type Shown, show, type Text, translate } from "@/i18n";
import { cn } from "@/lib/utils";
import { SETTING_REVEAL_EVENT, settingId } from "./setting-id";

/** Groups on a settings screen, read top to bottom in one column. */
export function SettingsStack({ children }: { children: ReactNode }) {
  return (
    <div data-slot="settings-stack" className="flex min-w-0 flex-col gap-7">
      {children}
    </div>
  );
}

const NestedGroup = createContext(false);

/**
 * The components below take English text and show it in the language of the
 * app. The English label of a row is also how search finds it.
 */
export type Label = Text | Shown;
export type Content = Text | Shown | ReactElement | false | null | undefined;

/** A titled group of rows. The title sits outside, so the box holds only rows. */
export function SettingsGroup({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: Label;
  description?: Content;
  /** One small control for the whole group, beside the title. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  return (
    <section
      data-slot="settings-group"
      aria-labelledby={title ? titleId : undefined}
      className={cn("min-w-0", className)}
    >
      {title ? (
        <div className="mb-2 flex items-end gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-sm font-semibold">
              {translate(title)}
            </h2>
            {description ? (
              <p className="mt-0.5 text-xs text-muted-foreground prose-text">
                {show(description)}
              </p>
            ) : null}
          </div>
          {action}
        </div>
      ) : null}
      <NestedGroup.Provider value>
        <div className="divide-y overflow-hidden rounded-xl bg-card shadow-raised ring-1 ring-border">
          {children}
        </div>
      </NestedGroup.Provider>
    </section>
  );
}

/**
 * Rows most people never change, folded into one line at the end of a group.
 * It opens by itself when search jumps to a row inside it.
 */
export function SettingsDisclosure({
  title,
  description,
  value,
  children,
  defaultOpen = false,
}: {
  title: Label;
  description?: Content;
  /** The current choice, readable while the rows are folded. */
  value?: Shown;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const rootRef = useRef<HTMLDivElement>(null);
  const contentId = useId();
  const nested = useContext(NestedGroup);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reveal = () => setOpen(true);
    root.addEventListener(SETTING_REVEAL_EVENT, reveal);
    return () => root.removeEventListener(SETTING_REVEAL_EVENT, reveal);
  }, []);

  return (
    <div
      ref={rootRef}
      data-slot="settings-disclosure"
      className={cn(
        !nested &&
          "overflow-hidden rounded-xl bg-card shadow-raised ring-1 ring-border",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{translate(title)}</span>
          {description ? (
            <span className="mt-0.5 block text-xs text-muted-foreground prose-text">
              {show(description)}
            </span>
          ) : null}
        </span>
        {value ? (
          <span
            title={value}
            className="max-w-[40%] shrink-0 truncate text-sm text-muted-foreground"
          >
            {value}
          </span>
        ) : null}
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-faint transition-transform duration-180 ease-out-soft",
            open && "rotate-90",
          )}
        />
      </button>
      <div id={contentId} data-open={open} className="disclosure">
        <div inert={!open} className="min-h-0 overflow-hidden">
          <div className="divide-y border-t">{children}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * One setting: name and explanation on the left, its control on the right.
 * `stacked` puts a wide control such as a text editor underneath, "narrow" only
 * in a narrow window. Search finds the row by its label, so a label is used once
 * per page.
 */
export function SettingRow({
  label,
  description,
  help,
  htmlFor,
  disabled = false,
  stacked = false,
  children,
  className,
}: {
  label: Label;
  description?: Content;
  /** Longer background that would crowd the row. */
  help?: Label;
  htmlFor?: string;
  disabled?: boolean;
  stacked?: boolean | "narrow";
  children?: ReactNode;
  className?: string;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div
      data-slot="setting-row"
      data-setting={settingId(label)}
      data-disabled={disabled || undefined}
      className={cn(
        "flex min-h-12 min-w-0 gap-x-6 gap-y-2.5 px-4 py-2.5 data-[flash=true]:animate-flash",
        stacked === true ? "flex-col" : "items-center justify-between",
        stacked === "narrow" && "max-[920px]:flex-col max-[920px]:items-start",
        // What has no room beside the name goes underneath.
        stacked === false && "narrow:flex-wrap",
        className,
      )}
    >
      <div
        className={cn(
          "min-w-0",
          stacked !== true && "flex-1",
          stacked === false && "narrow:basis-40",
        )}
      >
        <div className="flex items-center gap-1">
          <Label
            htmlFor={htmlFor}
            className={cn("text-sm font-medium", disabled && "opacity-55")}
          >
            {translate(label)}
          </Label>
          {help ? (
            <FieldHelp label={translate(label)} description={translate(help)} />
          ) : null}
        </div>
        {description ? (
          <div className="mt-0.5 text-xs text-muted-foreground prose-text">
            {show(description)}
          </div>
        ) : null}
      </div>
      {children ? (
        <div
          className={cn(
            "min-w-0",
            stacked === true
              ? "w-full"
              : "flex max-w-[60%] shrink-0 items-center gap-2 narrow:max-w-full",
            stacked === "narrow" && "max-w-[75%] max-[920px]:max-w-full",
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function SettingSwitch({
  label,
  description,
  help,
  checked,
  disabled,
  title,
  onCheckedChange,
}: {
  label: Label;
  description?: Content;
  help?: Label;
  checked: boolean;
  disabled?: boolean;
  /** Says why the switch is disabled. */
  title?: Label;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <SettingRow
      label={label}
      description={description}
      help={help}
      disabled={disabled}
    >
      <Switch
        aria-label={translate(label)}
        checked={checked}
        disabled={disabled}
        title={title && translate(title)}
        onCheckedChange={onCheckedChange}
      />
    </SettingRow>
  );
}

export interface SelectOption<T extends string = string> {
  value: T;
  label: Label | ReactElement;
  group?: Label;
  disabled?: boolean;
}

export function SettingSelect<T extends string>({
  label,
  description,
  help,
  value,
  options,
  disabled,
  title,
  onValueChange,
}: {
  label: Label;
  description?: Content;
  help?: Label;
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  disabled?: boolean;
  title?: Label;
  onValueChange: (value: T) => void;
}) {
  const optionGroups = options.reduce<
    Array<{ label: Label | undefined; options: SelectOption<T>[] }>
  >((groups, option) => {
    const existing = groups.find((group) => group.label === option.group);
    if (existing) {
      existing.options.push(option);
    } else {
      groups.push({ label: option.group, options: [option] });
    }
    return groups;
  }, []);

  return (
    <SettingRow
      label={label}
      description={description}
      help={help}
      disabled={disabled}
    >
      <Select value={value} disabled={disabled} onValueChange={onValueChange}>
        <SelectTrigger
          className="max-w-full min-w-40 sm:min-w-48"
          aria-label={translate(label)}
          title={title && translate(title)}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-w-96">
          {optionGroups.map((group) => (
            <SelectGroup key={group.label ?? "ungrouped"}>
              {group.label ? (
                <SelectLabel>{translate(group.label)}</SelectLabel>
              ) : null}
              {group.options.map((option) => (
                <SelectItem
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                >
                  {/* A long name ends in an ellipsis instead of being cut. */}
                  <span className="truncate">{show(option.label)}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </SettingRow>
  );
}

/** Two to four short choices shown at once, so switching takes one click. */
export function SettingSegmented<T extends string>({
  label,
  description,
  help,
  value,
  options,
  disabled,
  title,
  onValueChange,
}: {
  label: Label;
  description?: Content;
  help?: Label;
  value: T;
  options: ReadonlyArray<{ value: T; label: Label }>;
  disabled?: boolean;
  title?: Label;
  onValueChange: (value: T) => void;
}) {
  return (
    <SettingRow
      label={label}
      description={description}
      help={help}
      disabled={disabled}
      // Choices never shrink, so in a very narrow page they go underneath.
      className="*:last:max-w-none max-[740px]:flex-wrap max-[740px]:*:max-w-full max-[740px]:*:flex-initial"
    >
      <ToggleGroup.Root
        type="single"
        aria-label={translate(label)}
        title={title && translate(title)}
        value={value}
        disabled={disabled}
        // Pressing the current choice reports an empty value.
        onValueChange={(next) => next && onValueChange(next as T)}
        className="flex h-8 rounded-lg bg-muted p-0.5"
      >
        {options.map((option) => (
          <ToggleGroup.Item
            key={option.value}
            value={option.value}
            className="rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-[color,background-color,box-shadow] duration-120 outline-none not-disabled:hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus disabled:opacity-45 data-[state=on]:bg-segment data-[state=on]:text-foreground data-[state=on]:shadow-raised contrast-more:data-[state=on]:inset-ring contrast-more:data-[state=on]:inset-ring-control"
          >
            {translate(option.label)}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>
    </SettingRow>
  );
}

export function SettingSlider({
  label,
  description,
  help,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  disabled = false,
  valueLabel,
  onValueChange,
}: {
  label: Label;
  description?: Content;
  help?: Label;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  valueLabel?: string;
  onValueChange: (value: number) => void;
}) {
  const { draft, sliderProps } = useSliderDraft(value, onValueChange);

  return (
    <SettingRow
      label={label}
      description={description}
      help={help}
      disabled={disabled}
    >
      <div className="flex w-64 max-w-full items-center gap-3">
        <Slider
          aria-label={translate(label)}
          aria-disabled={disabled}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          {...sliderProps}
        />
        <output className="min-w-14 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
          {valueLabel ?? `${draft}${suffix}`}
        </output>
      </div>
    </SettingRow>
  );
}

export function SettingNumberInput({
  label,
  description,
  help,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  disabled = false,
  onValueChange,
}: {
  label: Label;
  description?: Content;
  help?: Label;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  onValueChange: (value: number) => void;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState(String(value));
  const focused = useRef(false);
  const canceled = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(String(value));
  }, [value]);

  const commit = () => {
    focused.current = false;
    if (canceled.current || !draft.trim()) {
      canceled.current = false;
      setDraft(String(value));
      return;
    }
    const parsed = Number(draft);
    const normalized = Number.isFinite(parsed)
      ? Math.max(min, Math.min(max, Math.round(parsed / step) * step))
      : value;
    setDraft(String(normalized));
    if (normalized !== value) {
      onValueChange(normalized);
    }
  };

  return (
    <SettingRow
      label={label}
      description={description}
      help={help}
      htmlFor={inputId}
      disabled={disabled}
    >
      <Input
        id={inputId}
        aria-label={translate(label)}
        type="number"
        inputMode="numeric"
        className="w-24 text-right tabular-nums [&::-webkit-inner-spin-button]:-mr-1 [&::-webkit-inner-spin-button]:ml-1.5"
        value={draft}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            canceled.current = true;
            setDraft(String(value));
            event.currentTarget.blur();
          }
        }}
      />
      {suffix ? (
        <span className="text-xs text-muted-foreground">{suffix}</span>
      ) : null}
    </SettingRow>
  );
}
