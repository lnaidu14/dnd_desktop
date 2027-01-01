import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import Playground from "./Playground";

test("can test attack rules against a separate target", async () => {
  const user = userEvent.setup();
  render(<MantineProvider><Playground /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Add test target" }));
  const target = screen.getByRole("region", { name: "Test Target conditions" });
  await user.click(within(target).getByRole("button", { name: "Add effect" }));
  async function select(control: HTMLElement, value: string) {
    await user.click(control);
    const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
    if (!options) throw new Error(`Options not found for ${value}`);
    await user.click(within(options).getByText(value));
  }
  await select(await within(target).findByRole("combobox", { name: "Condition preset" }), "Blinded");
  await user.click(within(target).getByRole("button", { name: "Add status effect" }));

  await select(screen.getByRole("combobox", { name: "Roll type" }), "Attack roll");
  await select(screen.getByRole("combobox", { name: /^Actor$/ }), "Demo Hero (character)");
  await select(screen.getByRole("combobox", { name: "Attack target (optional)" }), "Test Target (character)");
  expect(screen.getByText("Condition rules: Target: Blinded (advantage)")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Roll attack" }));
  expect(screen.getAllByText("Conditions: target: Blinded: advantage").length).toBeGreaterThan(0);
});

test("library entries replace the playground test target outside combat", async () => {
  const user = userEvent.setup();
  render(<MantineProvider><Playground /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Add test target" }));
  await user.click(screen.getByRole("button", { name: "Show creature library" }));
  await user.click(await screen.findByRole("button", { name: /Ember Burrower/ }));
  await user.click(await screen.findByRole("button", { name: "Add to campaign" }));
  expect(screen.getByRole("region", { name: "Ember Burrower conditions" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Test Target conditions" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Reset to default test target" }));
  expect(screen.getByRole("region", { name: "Test Target conditions" })).toBeInTheDocument();
});
