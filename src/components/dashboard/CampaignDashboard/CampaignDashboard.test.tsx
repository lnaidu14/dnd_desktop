import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Campaign } from "@/types/campaigns";
import { CampaignDashboard } from "./CampaignDashboard";

vi.mock("@tauri-apps/plugin-fs", () => ({
  BaseDirectory: { AppData: 14 },
  exists: vi.fn().mockResolvedValue(false),
  readDir: vi.fn(),
  writeFile: vi.fn(),
}));

const campaign: Campaign = {
  id: "campaign", schemaVersion: 1, name: "Test campaign",
  scenes: [], actors: [], spells: [], sessions: [], notes: [], rollHistory: [],
};

test("the sidebar can be hidden and reopened with its selected tab", async () => {
  const user = userEvent.setup();
  render(
    <MantineProvider>
      <CampaignDashboard campaign={campaign} onUpdateCampaign={vi.fn()} onCampaignRestored={vi.fn()} onBack={vi.fn()} />
    </MantineProvider>,
  );

  await user.click(screen.getByRole("tab", { name: "Dice" }));
  expect(screen.getByRole("heading", { name: "Dice Roller" })).toBeInTheDocument();
  const hide = screen.getByRole("button", { name: "Hide Sidebar" });
  expect(hide).toHaveAttribute("aria-expanded", "true");
  expect(hide).toHaveStyle({ position: "absolute" });
  await user.click(hide);
  const show = screen.getByRole("button", { name: "Show Sidebar" });
  expect(show).toHaveAttribute("aria-expanded", "false");
  expect(show).toHaveAttribute("aria-controls", "campaign-dashboard-sidebar");
  await user.click(show);
  expect(screen.getByRole("heading", { name: "Dice Roller" })).toBeInTheDocument();
});
