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

import presetAnimations from "unocss-preset-animations";
import presetShadcn from "unocss-preset-shadcn";
import {
  defineConfig,
  presetWind4,
  transformerDirectives,
  transformerVariantGroup,
} from "unocss";
import presetIcons from "@unocss/preset-icons";

// #ca8a04 in OKLCH. The shadcn preset wraps these channels in oklch().
const primary = "0.68064 0.14228 75.834";

export default defineConfig<object>({
  presets: [
    presetWind4({ preflights: { reset: false } }),
    presetAnimations(),
    presetShadcn({
      color: {
        base: "neutral",
        light: {
          primary,
          "primary-foreground": "1 0 0",
          ring: primary,
        },
        dark: {
          primary: "0.795 0.184 86.047",
          "primary-foreground": "1 0 0",
          ring: primary,
        },
      },
      radius: 0.625,
    }),
    presetIcons({
      collections: {
        mdi: () => import("@iconify-json/mdi").then((i) => i.icons),
      },
    }),
  ],
  theme: {
    colors: {
      success: {
        DEFAULT: "#16a34a",
        hover: "#22c55e",
        foreground: "#fff",
      },
    },
  },
  shortcuts: {
    container: "w-full mx-auto 2xl:max-w-1400px",
  },
  transformers: [transformerDirectives(), transformerVariantGroup()],
});
