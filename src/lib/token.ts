import { readFileSync, statSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const APP_FOLDER = "app.recordist.desktop";

/** Where Recordist keeps its data, as the app and its MCP gateway agree. On Linux, Obsidian from Flatpak has an XDG_DATA_HOME of its own, so the usual place is looked at too. */
export function dataDirs(platform: string, env: Record<string, string | undefined>, home: string): string[] {
  if (platform === "darwin") return [join(home, "Library", "Application Support", APP_FOLDER)];
  if (platform === "win32") return [join(env.LOCALAPPDATA || join(home, "AppData", "Local"), APP_FOLDER)];
  const usual = join(home, ".local", "share", APP_FOLDER);
  const named = env.XDG_DATA_HOME ? join(env.XDG_DATA_HOME, APP_FOLDER) : usual;
  return named === usual ? [usual] : [named, usual];
}

/** The token Recordist writes for the person's own tools. This one small file is the only thing the plugin reads outside the vault. */
export function readAppToken(dirs = dataDirs(process.platform, process.env, homedir())): string | null {
  for (const dir of dirs) {
    try {
      const file = join(dir, "api_token");
      if (statSync(file).size > 4096) continue;
      const token = readFileSync(file, "utf8").trim();
      if (token) return token;
    } catch {
      // Not there, or not readable: the next place, then none.
    }
  }
  return null;
}
