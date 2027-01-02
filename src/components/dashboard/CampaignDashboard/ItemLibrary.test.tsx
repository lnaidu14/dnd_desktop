import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { ItemDefinition } from "@/types/campaigns";
import ItemLibrary from "./ItemLibrary";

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
