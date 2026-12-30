// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { IconButton } from "./icon-button";
import { TooltipProvider } from "./tooltip";

it("takes its tooltip away when it opens a menu", async () => {
  const user = userEvent.setup();
  render(
    <TooltipProvider delayDuration={0}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label="More actions">…</IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Rename</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>,
  );
  await user.hover(screen.getByRole("button"));
  expect(await screen.findByRole("tooltip")).toBeTruthy();
  await user.click(screen.getByRole("button"));
  expect(screen.getByRole("menuitem", { name: "Rename" })).toBeTruthy();
  expect(screen.queryByRole("tooltip")).toBeNull();
});
