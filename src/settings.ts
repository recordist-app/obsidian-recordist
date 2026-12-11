import { type App, type Plugin, PluginSettingTab, type SettingDefinitionItem } from "obsidian";
import { DEFAULT_FOLDER } from "./lib/names";

export interface RecordistSettings {
  folder: string;
  /** The name of a secret in Obsidian's secret storage. The token itself is never in the plugin's data. */
  tokenSecret: string;
}

export function readSettings(saved: unknown): RecordistSettings {
  const data = (typeof saved === "object" && saved !== null ? saved : {}) as Record<string, unknown>;
  return {
    folder: typeof data.folder === "string" ? data.folder : DEFAULT_FOLDER,
    tokenSecret: typeof data.tokenSecret === "string" ? data.tokenSecret : "",
  };
}

export class RecordistSettingTab extends PluginSettingTab {
  constructor(app: App, plugin: Plugin) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: "Folder for meeting notes",
        desc: `New notes go here. The folder is created if it is missing. If this is empty, notes go to ${DEFAULT_FOLDER}.`,
        control: { type: "text", key: "folder", placeholder: DEFAULT_FOLDER },
      },
      {
        name: "Access token",
        desc: "Optional, and normally left blank. The plugin uses the token Recordist keeps on this device for your own tools. To use one of its own, make it in Recordist under Settings, Integrations, New token for another program, and save it here. A token made there can do everything Recordist's local API allows, including deleting meetings, which Recordist's own token cannot. Obsidian keeps the token in its secret storage on this device. Only the name you give it is saved in your vault, so a synced vault does not carry the token.",
        control: { type: "secret", key: "tokenSecret" },
      },
    ];
  }
}
