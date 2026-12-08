import { useState } from "react";
import { Campaign } from "@/types/campaigns";
import {
  BaseDirectory,
  exists,
  mkdir,
  readDir,
  remove,
} from "@tauri-apps/plugin-fs";
import { confirm } from "@tauri-apps/plugin-dialog";
import { notifications } from "@mantine/notifications";

import { useSettings } from "./settings";
import { campaignStorage } from "@/utils/campaignStorage";

export function useCampaigns() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [activeCampaign, setActiveCampaign] = useState<Campaign | null>(null);

  const [isCreateCampaignModalOpen, setIsCreateCampaignModalOpen] =
    useState(false);
  const { updateSettings } = useSettings();

  async function saveCampaign(campaign: Campaign) {
    await campaignStorage.save(campaign);
  }

  async function loadCampaigns(lastOpenedId?: string | null) {
    try {
      const dirExists = await exists("campaigns", {
        baseDir: BaseDirectory.AppData,
      });

      if (!dirExists) {
        await mkdir("campaigns", {
          baseDir: BaseDirectory.AppData,
          recursive: true,
        });
        return;
      }

      const entries = await readDir("campaigns", {
        baseDir: BaseDirectory.AppData,
      });

      const loadedCampaigns: Campaign[] = [];

      for (const entry of entries) {
        if (entry.isDirectory && entry.name) {
          try {
            const campaign = await campaignStorage.load(entry.name);
            if (campaign) loadedCampaigns.push(campaign);
          } catch (err) {
            console.error(`Failed to load campaign "${entry.name}":`, err);
            notifications.show({
              title: "Campaign could not be loaded",
              message:
                err instanceof Error
                  ? `${entry.name}: ${err.message}`
                  : `${entry.name}: ${String(err)}`,
              color: "red",
            });
          }
        }
      }

      setCampaigns(loadedCampaigns);

      if (lastOpenedId) {
        const found = loadedCampaigns.find((c) => c.id === lastOpenedId);
        if (found) setActiveCampaign(found);
      }
    } catch (err) {
      console.error("Failed to load campaigns:", err);
      notifications.show({
        title: "Campaigns could not be loaded",
        message: err instanceof Error ? err.message : String(err),
        color: "red",
      });
    }
  }

  async function handleDeleteCampaign(e: React.MouseEvent, campaignId: string) {
    e.stopPropagation();

    const confirmed = await confirm(
      "Are you sure you want to delete this campaign? All scenes inside it will be permanently deleted.",
      {
        title: "Delete Campaign",
        kind: "warning",
      },
    );

    if (!confirmed) {
      return;
    }

    try {
      await remove(`campaigns/${campaignId}`, {
        baseDir: BaseDirectory.AppData,
        recursive: true,
      });

      setCampaigns((prev) => prev.filter((c) => c.id !== campaignId));

      if (activeCampaign?.id === campaignId) {
        setActiveCampaign(null);
      }

      notifications.show({
        title: `Campaign deleted!`,
        message: "Campaign deleted successfully",
        color: "red",
      });
    } catch (err) {
      console.error("Failed to delete campaign:", err);
    }
  }

  async function handleUpdateCampaign(updatedCampaign: Campaign) {
    await saveCampaign(updatedCampaign);

    setActiveCampaign(updatedCampaign);

    setCampaigns((prev) =>
      prev.map((c) => (c.id === updatedCampaign.id ? updatedCampaign : c)),
    );
  }

  function handleCampaignRestored(restoredCampaign: Campaign) {
    setActiveCampaign(restoredCampaign);
    setCampaigns((previous) =>
      previous.map((campaign) =>
        campaign.id === restoredCampaign.id ? restoredCampaign : campaign,
      ),
    );
  }

  async function handleEditCampaign(updatedCampaign: Campaign) {
    try {
      await saveCampaign(updatedCampaign);

      setCampaigns((prev) =>
        prev.map((c) => (c.id === updatedCampaign.id ? updatedCampaign : c)),
      );
    } catch (err) {
      console.error("Failed to edit campaign:", err);
      notifications.show({
        title: "Campaign could not be saved",
        message: err instanceof Error ? err.message : String(err),
        color: "red",
      });
    }
  }

  async function handleCampaignCreated(newCampaign: Campaign) {
    setCampaigns((prev) => [...prev, newCampaign]);
    setIsCreateCampaignModalOpen(false);

    await updateSettings({ lastOpenedCampaign: newCampaign.id });
    notifications.show({
      title: `Campaign created!`,
      message: "Campaign created successfully",
      color: "green",
    });
  }

  async function handleSelectCampaign(campaign: Campaign) {
    setActiveCampaign(campaign);
    await updateSettings({ lastOpenedCampaign: campaign.id });
  }

  async function handleBackToCampaigns() {
    setActiveCampaign(null);
    await updateSettings({ lastOpenedCampaign: null });
  }

  return {
    campaigns,
    loadCampaigns,
    isCreateCampaignModalOpen,
    setIsCreateCampaignModalOpen,
    activeCampaign,
    handleCampaignCreated,
    handleSelectCampaign,
    handleDeleteCampaign,
    handleUpdateCampaign,
    handleCampaignRestored,
    handleEditCampaign,
    handleBackToCampaigns,
  };
}
