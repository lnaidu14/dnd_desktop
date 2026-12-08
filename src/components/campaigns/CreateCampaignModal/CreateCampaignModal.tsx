import { useState } from "react";

import { useForm } from "@mantine/form";
import { Campaign } from "@/types/campaigns";
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from "@/utils/campaigns";
import { campaignStorage } from "@/utils/campaignStorage";
import { open } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import { Button, SimpleGrid, Textarea, TextInput } from "@mantine/core";

interface CreateCampaignModalProps {
  onCampaignCreated: (campaign: Campaign) => void;
  onClose: () => void;
}

interface CampaignFormValues {
  name: string;
  description: string;
}

export function CreateCampaignModal({
  onCampaignCreated,
  onClose,
}: CreateCampaignModalProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const campaignForm = useForm<CampaignFormValues>({
    mode: "uncontrolled",
    initialValues: {
      name: "",
      description: "",
    },

    validate: {
      name: (value) =>
        value.length < 1 ? "Name must have at least 1 letter" : null,
    },
  });

  async function handleCreateCampaign(values: CampaignFormValues) {
    const { name, description } = values;
    if (!name.trim()) return;

    setIsSaving(true);
    try {
      const id = `campaign_${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      const newCampaign: Campaign = {
        id,
        schemaVersion: CURRENT_CAMPAIGN_SCHEMA_VERSION,
        name: name.trim(),
        description: description.trim(),
        updatedAt: now,
        activeSceneId: "",
        scenes: [],
        actors: [],
        spells: [],
        sessions: [],
        notes: [],
        rollHistory: [],
      };

      await campaignStorage.save(newCampaign);

      onCampaignCreated(newCampaign);
    } catch (err) {
      console.error("Failed to create campaign:", err);
      alert(
        `Error saving campaign: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleImportCampaign() {
    setIsImporting(true);
    try {
      const selectedPath = await open({
        multiple: false,
        filters: [{ name: "Campaign ZIP", extensions: ["zip"] }],
      });
      if (!selectedPath || typeof selectedPath !== "string") return;

      const campaign = await campaignStorage.importArchive(
        await readFile(selectedPath),
      );
      onCampaignCreated(campaign);
    } catch (error) {
      console.error("Failed to import campaign:", error);
      alert(
        `Error importing campaign: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(0, 0, 0, 0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          background: "#222",
          padding: "24px",
          borderRadius: "8px",
          width: "400px",
        }}
      >
        <h3>Create New Campaign</h3>

        <form onSubmit={campaignForm.onSubmit(handleCreateCampaign)}>
          <TextInput
            label="Name"
            placeholder="e.g., Curse of Strahd"
            key={campaignForm.key("name")}
            {...campaignForm.getInputProps("name")}
          />
          <Textarea
            mt="sm"
            label="Description"
            placeholder="Brief summary..."
            key={campaignForm.key("description")}
            {...campaignForm.getInputProps("description")}
          />
          <SimpleGrid cols={2}>
            <Button mt="sm" onClick={onClose} color="red" disabled={isSaving || isImporting}>
              Cancel
            </Button>
            <Button disabled={isSaving || isImporting} type="submit" mt="sm">
              {isSaving ? "Creating..." : "Create"}
            </Button>
          </SimpleGrid>
          <Button
            fullWidth
            mt="sm"
            variant="default"
            type="button"
            disabled={isSaving || isImporting}
            onClick={() => void handleImportCampaign()}
          >
            {isImporting ? "Importing..." : "Import campaign from ZIP"}
          </Button>
        </form>
      </div>
    </div>
  );
}
