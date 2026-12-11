import esbuild from "esbuild";
import { builtinModules } from "node:module";

// Left unminified, so anyone can read what the released file does.
await esbuild.build({
  banner: { js: "/* Recordist for Obsidian. Built by esbuild from the TypeScript in src/. */" },
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", ...builtinModules],
  format: "cjs",
  target: "es2022",
  logLevel: "info",
  outfile: "main.js",
});
