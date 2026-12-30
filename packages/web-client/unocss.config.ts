// Copyright (C) 2024-2025 Guyutongxue
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import {
  defineConfig,
  presetWind4,
  transformerDirectives,
  transformerVariantGroup,
} from "unocss";
import { colors, theme } from "unocss/preset-mini";
import presetUna from "@una-ui/preset";
import presetIcons from "@unocss/preset-icons";

export default defineConfig<object>({
  presets: [
    presetWind4({ preflights: { reset: false } }),
    presetIcons({
      collections: {
        mdi: () => import("@iconify-json/mdi").then((i) => i.icons),
      },
    }),
    presetUna(),
  ],
  theme: {
    breakpoint: theme.breakpoints,
    colors: {
      ...colors,
      // Una used stone for full gray names, but gray for numbered aliases.
      gray: { ...colors.stone, 4: colors.gray[400], 5: colors.gray[500] },
      brand: colors.yellow[600],
      input: colors.stone[200],
      primary: { ...colors.yellow, DEFAULT: colors.yellow[600] },
      foreground: colors.stone[950],
      background: colors.white,
      error: colors.red,
      info: colors.blue,
      warning: colors.amber,
    },
  },
  // Keep the existing control sizes and states across Una UI’s theme change.
  shortcuts: [
    {
      container: "w-full mx-auto px-8 2xl:max-w-1400px",
      btn: "inline-flex items-center justify-center gap-x-0.5em h-2.5em px-1em py-0.5em rounded-md bg-transparent text-0.875em font-medium leading-5 whitespace-nowrap cursor-pointer transition-colors btn-disabled",
      input:
        "block w-full rounded-md border-0 bg-transparent px-0.8571428571em py-0.5em text-0.875em leading-6 placeholder:text-gray-400 shadow-xs outline-hidden ring-inset ring-gray-200 input-disabled",
      "input-outline": "ring-1 focus:ring-2 focus:ring-primary-500",
      "input-solid": "input-outline ring-primary-500",
      alert: "p-1em",
      "alert-description": "text-0.875em leading-1.625em text-warning-800/90",
      "alert-border-warning":
        "border-l-4 border-warning-400 bg-warning-50 text-warning-400",
      "badge-soft-error": "bg-error-50 text-error-700 ring-1 ring-error-700/10",
    },
    [
      /^alert-outline-(error|info)$/,
      ([, c]) => `rounded-md border border-${c}-600 text-${c}-600`,
    ],
    [
      /^btn-focus(?:-(.+))?$/,
      ([, c = "primary"]) =>
        `focus-visible:outline-${c}-600 focus-visible:outline-2 focus-visible:outline-offset-2`,
    ],
    [
      /^btn-solid(?:-(primary|green|red))?$/,
      ([, c = "primary"]) =>
        `btn-focus-${c} text-background shadow-xs bg-${c}-600 hover:bg-${c}-500`,
    ],
    [
      /^btn-outline(?:-(.+))?$/,
      ([, c = "primary"]) =>
        `btn-focus-${c} text-${c}-500 ring-1 ring-inset ring-${c}-500 hover:bg-${c}-50`,
    ],
    [
      /^btn-soft(?:-(.+))?$/,
      ([, c = "primary"]) =>
        `btn-focus-${c} text-${c}-600 bg-${c}-50 hover:bg-${c}-100`,
    ],
    [
      /^btn-ghost(?:-(.+))?$/,
      ([, c = "primary"]) => `btn-focus-${c} text-${c}-600 hover:bg-${c}-100`,
    ],
  ],
  transformers: [transformerDirectives(), transformerVariantGroup()],
});
