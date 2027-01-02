import { MantineProvider } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Campaign, Spell } from "@/types/campaigns";
import { EXAMPLE_CREATURES } from "@/utils/creatureLibrary";
import { CampaignDashboard } from "./CampaignDashboard";

const spellStore = vi.hoisted(() => ({ load: vi.fn(), update: vi.fn() }));
const native = vi.hoisted(() => ({ appDataDir: vi.fn(), openPath: vi.fn() }));
vi.mock("@/utils/spellLibraryStorage", () => ({ spellLibraryStorage: spellStore }));

vi.mock("@tauri-apps/api/path", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tauri-apps/api/path")>(),
  appDataDir: native.appDataDir,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openPath: native.openPath }));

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

test("saves the campaign's coin weight preference", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<MantineProvider><CampaignDashboard campaign={campaign} onUpdateCampaign={save}
    onCampaignRestored={vi.fn()} onBack={vi.fn()} /></MantineProvider>);
  await user.click(screen.getByRole("tab", { name: "Settings" }));
  const setting = screen.getByRole("switch", { name: /Include coins in carried weight/ });
  expect(setting).toBeChecked();
  await user.click(setting);
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ includeCoinWeight: false })));
});

test("opens the app data folder from settings", async () => {
  const folder = "C:\\Users\\Tester\\AppData\\Roaming\\com.lala.dnd-desktop";
  native.appDataDir.mockResolvedValue(folder);
  native.openPath.mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<MantineProvider><CampaignDashboard campaign={campaign} onUpdateCampaign={vi.fn()}
    onCampaignRestored={vi.fn()} onBack={vi.fn()} /></MantineProvider>);
  await user.click(screen.getByRole("tab", { name: "Settings" }));
  await user.click(screen.getByRole("button", { name: "Browse Local Files" }));
  await waitFor(() => expect(native.openPath).toHaveBeenCalledWith(folder));
});

test("reports errors opening the app data folder", async () => {
  native.appDataDir.mockResolvedValue("C:\\app-data");
  native.openPath.mockRejectedValue(new Error("Access denied"));
  const notification = vi.spyOn(notifications, "show");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<MantineProvider><CampaignDashboard campaign={campaign} onUpdateCampaign={vi.fn()}
    onCampaignRestored={vi.fn()} onBack={vi.fn()} /></MantineProvider>);
  await user.click(screen.getByRole("tab", { name: "Settings" }));
  await user.click(screen.getByRole("button", { name: "Browse Local Files" }));
  await waitFor(() => expect(notification).toHaveBeenCalledWith(expect.objectContaining({
    title: "App data folder could not be opened", message: "Access denied",
  })));
  notification.mockRestore();
  error.mockRestore();
});

test("labels the NPC and monster library as Actors", async () => {
  const user = userEvent.setup();
  render(<MantineProvider><CampaignDashboard campaign={campaign} onUpdateCampaign={vi.fn()}
    onCampaignRestored={vi.fn()} onBack={vi.fn()} /></MantineProvider>);
  await user.click(screen.getByRole("tab", { name: "Library" }));
  expect(screen.getByRole("radio", { name: "Actors" })).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "Creatures" })).not.toBeInTheDocument();
});

test("editing a library spell updates every linked actor while preserving actor choices", async () => {
  const spell: Spell = { id: "spell", name: "Test spell", level: 1, description: "Original" };
  let library = [spell];
  spellStore.load.mockImplementation(async () => structuredClone(library));
  spellStore.update.mockImplementation(async (change: (current: Spell[]) => Spell[]) => {
    library = change(structuredClone(library));
    return structuredClone(library);
  });
  const actors = EXAMPLE_CREATURES.map((actor) => ({
    ...actor, spells: [{ spellId: spell.id, definition: spell, prepared: true, sourceId: actor.id, notes: "Keep" }],
  }));
  const save = vi.fn().mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<MantineProvider><CampaignDashboard campaign={{ ...campaign, actors }}
    onUpdateCampaign={save} onCampaignRestored={vi.fn()} onBack={vi.fn()} /></MantineProvider>);
  await user.click(screen.getByRole("tab", { name: "Library" }));
  await user.click(screen.getByText("Spells"));
  await user.click(await screen.findByRole("button", { name: "Edit Test spell" }));
  const dialog = await screen.findByRole("dialog", { name: "Spell details" });
  const description = within(dialog).getByRole("textbox", { name: "Description" });
  await user.clear(description);
  await user.type(description, "Revised");
  await user.click(within(dialog).getByRole("button", { name: "Save spell" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  const saved = save.mock.calls[0][0] as Campaign;
  expect(saved.actors.map((actor) => actor.spells[0])).toEqual(actors.map((actor) => ({
    ...actor.spells[0], definition: { ...spell, description: "Revised", categories: [] },
  })));
});

test("refreshes linked actor spells when returning to the Actors tab", async () => {
  const spell: Spell = { id: "spell", name: "Test spell", level: 1, description: "Original" };
  spellStore.load.mockResolvedValue([{ ...spell, description: "Updated" }]);
  const actor = { ...EXAMPLE_CREATURES[0], spells: [{ spellId: spell.id, definition: spell, prepared: true }] };
  const save = vi.fn().mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<MantineProvider><CampaignDashboard campaign={{ ...campaign, actors: [actor] }}
    onUpdateCampaign={save} onCampaignRestored={vi.fn()} onBack={vi.fn()} /></MantineProvider>);
  await user.click(screen.getByRole("tab", { name: "Actors" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  const saved = save.mock.calls[0][0] as Campaign;
  expect(saved.actors[0].spells[0]).toMatchObject({ prepared: true, definition: { description: "Updated" } });
});
