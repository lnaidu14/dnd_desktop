import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test } from "vitest";
import type { Actor } from "@/types/campaigns";
import { EXAMPLE_CREATURES } from "@/utils/creatureLibrary";
import { EXAMPLE_ITEMS } from "@/utils/itemLibrary";
import ActorInventory from "./ActorInventory";

const itemStore = {
  load: async () => structuredClone(EXAMPLE_ITEMS),
  update: async () => structuredClone(EXAMPLE_ITEMS),
};

async function selectOption(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  const control = await screen.findByRole("combobox", { name: label });
  await user.click(control);
  const list = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
  if (!list) throw new Error(`Options not found for ${label}`);
  await user.click(within(list).getByText(option));
}

test("shows automatic AC guidance on hover or click", async () => {
  const user = userEvent.setup();
  render(<MantineProvider><ActorInventory actor={EXAMPLE_CREATURES[0]} store={itemStore} onUpdateActor={async () => true} /></MantineProvider>);
  const info = screen.getByRole("button", { name: "About automatic AC" });
  expect(screen.queryByText(/Automatic AC uses armor/)).not.toBeInTheDocument();
  await user.hover(info);
  expect(await screen.findByText(/Automatic AC uses armor/)).toHaveTextContent("Switching it off restores your manual AC");
  await user.unhover(info);
  await waitFor(() => expect(info).toHaveAttribute("aria-expanded", "false"));
  await user.click(info);
  expect(info).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByText(/Automatic AC uses armor/)).toBeInTheDocument();
});

test("adds and equips armor and switches between automatic and manual AC", async () => {
  let latest: Actor = { ...EXAMPLE_CREATURES[0], abilityScores: { ...EXAMPLE_CREATURES[0].abilityScores, dexterity: 16 },
    inventory: [{ id: "tools", name: "Travel Tools", quantity: 1, weight: 3 }] };
  function Harness() {
    const [actor, setActor] = useState<Actor>(latest);
    return <ActorInventory actor={actor} store={itemStore} playground onUpdateActor={async (updated) => {
      latest = updated; setActor(updated); return true;
    }} />;
  }
  const user = userEvent.setup();
  const { container } = render(<MantineProvider><Harness /></MantineProvider>);
  expect(screen.getByText("No items equipped.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Manage inventory" }));
  expect(await screen.findByRole("dialog", { name: /inventory/ })).toHaveTextContent("Travel Tools x1");
  await user.click(screen.getByRole("button", { name: "Add custom item" }));
  expect(await screen.findByRole("dialog", { name: "Inventory item" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(await screen.findByRole("dialog", { name: /inventory/ })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Add from library" }));
  await selectOption(user, "Item", "Chain Shirt");
  await user.click(screen.getByRole("button", { name: "Add selected item" }));
  expect(latest.inventory[1]).toMatchObject({ name: "Chain Shirt", quantity: 1 });
  expect(latest.armorClass).toBe(12);
  await selectOption(user, "Equipment slot for Chain Shirt", "Body armor");
  expect(latest.inventory[1].slot).toBe("armor");
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText("Chain Shirt - Body armor")).toBeInTheDocument();
  expect(within(container).queryByText(/Travel Tools/)).not.toBeInTheDocument();
  expect(screen.getByText("AC: 12 (manual)")).toBeInTheDocument();
  expect(latest.armorClass).toBe(12);
  await user.click(screen.getByRole("switch", { name: "Calculate AC from equipment" }));
  expect(latest.armorClass).toBe(15);
  expect(screen.getByText("AC: 15 (automatic)")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Manage inventory" }));
  await selectOption(user, "Equipment slot for Chain Shirt", "Not equipped");
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText("AC: 13 (automatic)")).toBeInTheDocument();
  await user.click(screen.getByRole("switch", { name: "Calculate AC from equipment" }));
  expect(screen.getByText("AC: 12 (manual)")).toBeInTheDocument();
});

test("tracks currency and shows item weights in the inventory and breakdown", async () => {
  let latest: Actor = { ...EXAMPLE_CREATURES[0], inventory: [
    { ...EXAMPLE_ITEMS[1], id: "armor", quantity: 1 },
    { id: "tools", name: "Travel Tools", quantity: 1, weight: 3 },
  ] };
  function Harness() {
    const [actor, setActor] = useState<Actor>(latest);
    return <ActorInventory actor={actor} store={itemStore} playground onUpdateActor={async (updated) => {
      latest = updated; setActor(updated); return true;
    }} />;
  }
  const user = userEvent.setup();
  render(<MantineProvider><Harness /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Edit currency" }));
  const currency = await screen.findByRole("dialog", { name: "Edit currency" });
  const gold = within(currency).getByRole("textbox", { name: "Gold" });
  await user.clear(gold);
  await user.type(gold, "100");
  await user.click(within(currency).getByRole("button", { name: "Save currency" }));
  expect(latest.currency?.gold).toBe(100);
  expect(screen.getByText(/Total weight: 25 lb/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show weight breakdown" }));
  expect(await screen.findByText("Chain Shirt x1: 20 lb (20 lb each)")).toBeInTheDocument();
  expect(screen.getByText("Gold: 100 coins, 2 lb")).toBeInTheDocument();
  expect(screen.getByText(/Coin weight is included in the total/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show weight breakdown" }));
  await user.click(screen.getByRole("button", { name: "Manage inventory" }));
  expect(await screen.findByText("Weight: 20 lb each, 20 lb total")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Edit Chain Shirt" }));
  const item = await screen.findByRole("dialog", { name: "Inventory item" });
  const quantity = within(item).getByRole("textbox", { name: "Quantity" });
  await user.clear(quantity);
  await user.type(quantity, "2");
  await user.click(within(item).getByRole("button", { name: "Save inventory item" }));
  await waitFor(() => expect(latest.inventory[0].quantity).toBe(2));
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText(/Total weight: 45 lb/)).toBeInTheDocument();
});

test("retains and displays old inventory records without assuming their weight or equipment slot", async () => {
  const actor = { ...EXAMPLE_CREATURES[0], inventory: [{ id: "old", name: "Old item", quantity: 1, equipped: true }] };
  const user = userEvent.setup();
  let latest: Actor = actor;
  function Harness() {
    const [current, setCurrent] = useState<Actor>(actor);
    return <ActorInventory actor={current} store={itemStore} onUpdateActor={async (updated) => {
      latest = updated; setCurrent(updated); return true;
    }} />;
  }
  render(<MantineProvider><Harness /></MantineProvider>);
  expect(screen.getByText(/some item weights are unspecified/)).toBeInTheDocument();
  expect(screen.getByText(/Old item - Previously marked equipped/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Manage inventory" }));
  await user.click(await screen.findByRole("button", { name: "Clear equipped status" }));
  expect(latest.inventory[0]).toMatchObject({ id: "old", equipped: false });
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText("No items equipped.")).toBeInTheDocument();
});

test("displays fractional total weight without floating-point artifacts", () => {
  const actor = {
    ...EXAMPLE_CREATURES[0],
    inventory: [{ id: "small", name: "Small item", quantity: 3, weight: 0.1 }],
  };
  render(<MantineProvider><ActorInventory actor={actor} store={itemStore} onUpdateActor={async () => true} /></MantineProvider>);
  expect(screen.getByText(/Total weight: 0\.3 lb/)).toBeInTheDocument();
});

test("shows unknown weights and optionally excludes coin weight", async () => {
  const actor = {
    ...EXAMPLE_CREATURES[0],
    inventory: [
      { id: "known", name: "Known", quantity: 2, weight: 1.5 },
      { id: "unknown", name: "Unknown", quantity: 1 },
    ],
    currency: { copper: 25, silver: 0, electrum: 0, gold: 75, platinum: 0 },
  };
  const user = userEvent.setup();
  const renderInventory = (includeCoinWeight: boolean) => <MantineProvider><ActorInventory actor={actor}
    store={itemStore} includeCoinWeight={includeCoinWeight} onUpdateActor={async () => true} /></MantineProvider>;
  const { rerender } = render(renderInventory(true));
  expect(screen.getByText(/Total weight: 5 lb.*unspecified/)).toBeInTheDocument();
  rerender(renderInventory(false));
  expect(screen.getByText(/Total weight: 3 lb.*unspecified/)).toBeInTheDocument();
  await user.hover(screen.getByText(/Total weight: 3 lb/));
  expect(await screen.findByText("Known x2: 3 lb (1.5 lb each)")).toBeInTheDocument();
  await user.unhover(screen.getByText(/Total weight: 3 lb/));
  await waitFor(() => expect(screen.getByRole("button", { name: "Show weight breakdown" })).toHaveAttribute("aria-expanded", "false"));
  await user.click(screen.getByRole("button", { name: "Show weight breakdown" }));
  expect(await screen.findByText("Known x2: 3 lb (1.5 lb each)")).toBeInTheDocument();
  expect(screen.getByText("Unknown x1: weight not specified")).toBeInTheDocument();
  expect(screen.getByText("Copper: 25 coins, 0.5 lb")).toBeInTheDocument();
  expect(screen.getByText(/Coin weight is excluded in the total/)).toBeInTheDocument();
});
