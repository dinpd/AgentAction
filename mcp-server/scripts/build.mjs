// Bundles the stdio server into dist/stdio.js. The shared console precheck and the @cfworker validator are
// bundled in; the MCP SDK and zod stay external and are installed as dependencies of the package.
import { build } from "esbuild";
import { chmodSync } from "node:fs";

await build({
  entryPoints: ["src/stdio.ts"],
  outfile: "dist/stdio.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  tsconfig: "tsconfig.json",
  external: ["@modelcontextprotocol/sdk", "@modelcontextprotocol/sdk/*", "zod"],
  logLevel: "info",
});
chmodSync("dist/stdio.js", 0o755);
