import {
  CheckIcon,
  CircleAlertIcon,
  InfoIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { t } from "@/i18n";

/** Theme colors come from the tokens, so the toaster needs no theme prop. */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-right"
      offset={20}
      gap={8}
      visibleToasts={3}
      containerAriaLabel={t("Notifications")}
      icons={{
        success: <CheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4 text-info" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <CircleAlertIcon className="size-4 text-destructive" />,
      }}
      toastOptions={{
        unstyled: true,
        closeButtonAriaLabel: t("Close toast"),
        // Sonner removes a toast 200 ms after it starts to leave.
        style: {
          transitionDuration: "200ms",
          transitionTimingFunction: "var(--ease-out-soft)",
        },
        classNames: {
          toast:
            "flex w-full items-start gap-2.5 rounded-xl bg-popover px-4 py-3 text-sm text-popover-foreground shadow-pop",
          icon: "mt-0.5 shrink-0",
          content: "min-w-0 flex-1",
          title: "font-medium overflow-wrap-anywhere",
          description:
            "mt-0.5 max-h-40 overflow-y-auto text-muted-foreground overflow-wrap-anywhere select-text",
          actionButton:
            "shrink-0 rounded-md px-2 py-0.5 text-sm font-medium text-primary hover:bg-accent",
          closeButton:
            "order-last grid size-5 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-3.5",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
