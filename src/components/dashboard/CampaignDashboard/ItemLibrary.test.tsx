import { MantineProvider } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ItemDefinition } from "@/types/campaigns";
import { serializeItemLibrary } from "@/utils/itemLibrary";
import ItemLibrary from "./ItemLibrary";

const native = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn(), readTextFile: vi.fn(), writeTextFile: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ...native, confirm: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: native.readTextFile, writeTextFile: native.writeTextFile }));

test("creates a custom item and finds it by category", async () => {
  let items: ItemDefinition[] = [];
  const store = {
    load: async () => structuredClone(items),
    update: async (change: (current: ItemDefinition[]) => ItemDefinition[]) => {
      items = change(structuredClone(items));
      return structuredClone(items);
    },
  };
  const user = userEvent.setup();
  render(<MantineProvider><ItemLibrary store={store} playground /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "New item" }));
  const dialog = await screen.findByRole("dialog", { name: "Item details" });
  await user.type(within(dialog).getByRole("textbox", { name: "Item name" }), "Moon compass");
  await user.click(within(dialog).getByRole("combobox", { name: "Categories" }));
  await user.click(within(dialog).getByText("Tools"));
  await user.type(within(dialog).getByRole("textbox", { name: "Description" }), "Points toward moonlight.");
  await user.click(within(dialog).getByRole("button", { name: "Save item" }));
  expect(items).toMatchObject([{ name: "Moon compass", categories: ["tool"], description: "Points toward moonlight." }]);
  expect(await screen.findByRole("button", { name: "Edit Moon compass" })).toBeInTheDocument();
  const category = screen.getByRole("combobox", { name: "Category" });
  await user.click(category);
  const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${category.id}-label"]`);
  if (!options) throw new Error("Category options not found");
  await user.click(within(options).getByText("Tools"));
  expect(screen.getByRole("button", { name: "Edit Moon compass" })).toBeInTheDocument();
});

test("exports items and reviews imports without duplicating existing IDs or names", async () => {
  const existing: ItemDefinition = { id: "original", name: "Rope", categories: ["tool"] };
  const fresh: ItemDefinition = { id: "new", name: "Moon compass", categories: ["magic"], weight: 1 };
  let items = [existing];
  const store = {
    load: async () => structuredClone(items),
    update: vi.fn(async (change: (current: ItemDefinition[]) => ItemDefinition[]) => {
      items = change(structuredClone(items));
      return structuredClone(items);
    }),
  };
  native.save.mockResolvedValue("items.json");
  native.open.mockResolvedValue("items.json");
  native.readTextFile.mockResolvedValue(serializeItemLibrary([
    { ...existing, name: "Renamed rope" },
    { ...existing, id: "other", name: " ROPE " },
    fresh,
    { ...fresh, id: "duplicate", name: "moon COMPASS" },
  ]));
  const user = userEvent.setup();
  render(<MantineProvider><ItemLibrary store={store} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Export items" }));
  await waitFor(() => expect(native.writeTextFile).toHaveBeenCalledWith("items.json", serializeItemLibrary([existing])));
  await user.click(screen.getByRole("button", { name: "Import items" }));
  const review = await screen.findByRole("dialog", { name: "Review item import" });
  expect(within(review).getByText("Import 1 new item(s)?")).toBeInTheDocument();
  expect(within(review).getByText("Renamed rope - same ID as Rope")).toBeInTheDocument();
  expect(within(review).getByText("ROPE - already exists")).toBeInTheDocument();
  expect(within(review).getByText("moon COMPASS - already exists")).toBeInTheDocument();
  expect(store.update).not.toHaveBeenCalled();
  await user.click(within(review).getByRole("button", { name: "Yes, import items" }));
  await waitFor(() => expect(items).toEqual([existing, fresh]));
});

test("rejects invalid item imports without modifying the library", async () => {
  const item: ItemDefinition = { id: "original", name: "Rope", categories: ["tool"] };
  const store = { load: async () => [item], update: vi.fn() };
  native.open.mockResolvedValue("invalid.json");
  native.readTextFile.mockResolvedValue('{"version":1,"items":[{}]}');
  const notification = vi.spyOn(notifications, "show");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<MantineProvider><ItemLibrary store={store} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Import items" }));
  await waitFor(() => expect(notification).toHaveBeenCalledWith(expect.objectContaining({ title: "Item library import failed" })));
  expect(store.update).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog", { name: "Review item import" })).not.toBeInTheDocument();
  notification.mockRestore();
  error.mockRestore();
});
