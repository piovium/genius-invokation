import { isAbsolute } from "node:path";
import { build } from "rolldown";
import { dts } from "rolldown-plugin-dts";

// Keep declaration resolution separate from Vite's JS and CSS plugins.
export function declarations(bundledPackages = []) {
  return {
    name: "gi-tcg:declarations",
    apply: "build",
    async writeBundle({ dir }) {
      await build({
        input: this.environment.config.build.lib.entry,
        external: (id) =>
          !id.startsWith(".") && !isAbsolute(id) && !bundledPackages.includes(id),
        plugins: [dts({ generator: "tsgo", dtsOnly: true })],
        output: { dir },
      });
    },
  };
}
