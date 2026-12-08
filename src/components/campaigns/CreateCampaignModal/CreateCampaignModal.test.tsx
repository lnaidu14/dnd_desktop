import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Campaign } from "@/types/campaigns";

const { openMock, readFileMock, importArchiveMock } = vi.hoisted(() => ({
  openMock: vi.fn(),
  readFileMock: vi.fn(),
  importArchiveMock: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: openMock }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readFile: readFileMock }));
vi.mock("@/utils/campaignStorage", () => ({
  campaignStorage: {
    importArchive: importArchiveMock,
    save: vi.fn(),
  },
}));

import { CreateCampaignModal } from "./CreateCampaignModal";

const importedCampaign = {
  id: "campaign-imported",
  schemaVersion: 5,
  name: "Imported Campaign",
} as Campaign;

describe("CreateCampaignModal campaign import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    openMock.mockResolvedValue("campaign.zip");
    readFileMock.mockResolvedValue(new Uint8Array([1, 2, 3]));
    importArchiveMock.mockResolvedValue(importedCampaign);
  });

  test("imports a selected ZIP and adds it to campaigns", async () => {
    const user = userEvent.setup();
    const onCampaignCreated = vi.fn();

    render(
      <MantineProvider>
        <CreateCampaignModal
          onCampaignCreated={onCampaignCreated}
          onClose={vi.fn()}
        />
      </MantineProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Import campaign from ZIP" }),
    );

    await waitFor(() => {
      expect(importArchiveMock).toHaveBeenCalledWith(
        new Uint8Array([1, 2, 3]),
      );
      expect(onCampaignCreated).toHaveBeenCalledWith(importedCampaign);
    });
    expect(openMock).toHaveBeenCalledWith({
      multiple: false,
      filters: [{ name: "Campaign ZIP", extensions: ["zip"] }],
    });
    expect(readFileMock).toHaveBeenCalledWith("campaign.zip");
  });

  test("does not import when the file picker is cancelled", async () => {
    openMock.mockResolvedValue(null);
    const onCampaignCreated = vi.fn();
    render(
      <MantineProvider>
        <CreateCampaignModal
          onCampaignCreated={onCampaignCreated}
          onClose={vi.fn()}
        />
      </MantineProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Import campaign from ZIP" }),
    );

    await waitFor(() => expect(openMock).toHaveBeenCalledOnce());
    expect(readFileMock).not.toHaveBeenCalled();
    expect(importArchiveMock).not.toHaveBeenCalled();
    expect(onCampaignCreated).not.toHaveBeenCalled();
  });
});
