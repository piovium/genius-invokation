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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { Button } from "#solid-ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#solid-ui/components/ui/tooltip";
import type { JSX } from "@solidjs/web";

export function RoomSettingHint(props: {
  label: string;
  children: JSX.Element;
}) {
  return (
    <Tooltip type="label" delay={200} toggleable>
      <TooltipTrigger
        aria-label={props.label}
        render={(part) => (
          <Button
            {...part}
            variant="ghost"
            size="icon-xs"
            class="rounded-full text-muted-foreground"
          />
        )}
      >
        <i class="i-mdi-information-outline size-4" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent
        variant="popover"
        side="top"
        sideOffset={6}
        class="flex flex-col py-2"
      >
        {props.children}
      </TooltipContent>
    </Tooltip>
  );
}
