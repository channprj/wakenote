import { Tabs } from "radix-ui";
import type { ComponentProps } from "react";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";
import type { SettingsSection } from "@/lib/navigation";

/** Settings the way App mounts them: the tabs in the sidebar, the panel beside. */
export function SettingsHarness({
  onSectionChange = () => {},
  ...props
}: ComponentProps<typeof SettingsPage> & {
  onSectionChange?: (section: SettingsSection) => void;
}) {
  return (
    <Tabs.Root
      orientation="vertical"
      value={props.section}
      onValueChange={(value) => onSectionChange(value as SettingsSection)}
    >
      <SettingsSidebar
        section={props.section}
        onBack={() => {}}
        onJump={(entry) => onSectionChange(entry.section)}
      />
      <SettingsPage {...props} />
    </Tabs.Root>
  );
}
