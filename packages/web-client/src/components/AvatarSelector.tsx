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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { Avatar, AvatarImage } from "#solid-ui/components/ui/avatar";
import { Button } from "#solid-ui/components/ui/button";
import {
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "#solid-ui/components/ui/dialog";
import { For } from "solid-js";
import { useI18n } from "../i18n";
import { avatarToUrl } from "../utils";

export function AvatarSelector(props: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const avatarUrls = AVATARS.map(avatarToUrl);
  return (
    <DialogContent
      class="max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-xl"
      closeLabel={t("close")}
    >
      <DialogHeader>
        <DialogTitle>{t("selectAvatar")}</DialogTitle>
      </DialogHeader>
      <div class="grid grid-cols-4 sm:grid-cols-6 gap-2 overflow-y-auto p-1">
        <For each={avatarUrls}>
          {(url, index) => (
            <Button
              class="h-auto aspect-square rounded-full p-0 aria-pressed:ring-2 aria-pressed:ring-primary"
              variant="ghost"
              aria-pressed={props.value === url ? "true" : "false"}
              aria-label={t("avatar", { number: index() + 1 })}
              onClick={() => props.onChange(url)}
            >
              <Avatar class="size-full">
                <AvatarImage src={url} alt="" />
              </Avatar>
            </Button>
          )}
        </For>
      </div>
    </DialogContent>
  );
}
