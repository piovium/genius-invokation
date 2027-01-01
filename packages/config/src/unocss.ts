// Copyright (C) 2026 Piovium Labs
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

import type { Preset } from "unocss";
import { presetWind4, type Theme } from "unocss/preset-wind4";
import { colors, theme } from "unocss/preset-mini";

export function scopedWind4(
  scope: string,
): Preset<Theme> {
  const preset = presetWind4({ preflights: { reset: false } });
  return {
    ...preset,
    postprocess: (obj) => {
      // Wind4 also runs postprocessors on @property declarations.
      if (!obj.selector.startsWith("@")) {
        obj.selector = `${obj.selector}:where(${scope},${scope} *)`;
      }
    },
    theme: {
      ...preset.theme,
      colors,
      breakpoint: theme.breakpoints,
      radius: theme.borderRadius,
      blur: theme.blur,
    },
    // Keep theme variables local so the host and embedded widgets can use different palettes.
    preflights: preset.preflights?.map((preflight) =>
      preflight.layer === "theme"
        ? {
            ...preflight,
            getCSS: async (ctx) =>
              (await preflight.getCSS(ctx))?.replace(":root, :host", scope),
          }
        : preflight,
    ),
  };
}
