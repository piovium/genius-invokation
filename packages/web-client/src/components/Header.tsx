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

import { Avatar, AvatarImage } from "#solid-ui/components/ui/avatar";
import { Badge } from "#solid-ui/components/ui/badge";
import {
  NativeSelect,
  NativeSelectOption,
} from "#solid-ui/components/ui/native-select";
import { paths } from "../router";
import { useNavigate } from "@solidjs/router";
import { Show } from "solid-js";
import { IS_BETA } from "@gi-tcg/config";
import Logo from "./Logo.svg";
import Title from "./Title.svg";
import LanguageIcon from "./Language.svg";
import { useAuth } from "../auth";
import { Locale, useI18n } from "../i18n";
import { Button } from "#solid-ui/components/ui/button";

const USE_LOGO = true;

export function Header() {
  const navigate = useNavigate();
  const { status, logout, avatarUrl } = useAuth();
  const { t, locale, setLocale } = useI18n();
  return (
    <header class="fixed top-0 left-0 w-100dvw flex flex-row h-[calc(3rem+var(--root-padding-top))] md:h-[calc(4rem+var(--root-padding-top))] pt-[var(--root-padding-top)] bg-background z-40 px-4 shadow-md items-center gap-2">
      <img src={Logo} alt="" class="h-10 md:h-12" />
      <div class="min-w-0 flex-grow flex flex-col md:flex-row items-start md:items-end gap-1 md:gap-2">
        <h1 class="max-w-full text-xl line-height-none font-bold">
          <a href={paths()}>
            <Show when={USE_LOGO} fallback={t("platformTitle")}>
              <img
                src={Title}
                class="h-5 md:h-6 object-contain"
                alt={t("platformLogoAlt")}
              />
            </Show>
          </a>
        </h1>
        <Show when={IS_BETA}>
          <Badge variant="destructive" class="max-w-full truncate">
            {t("includeUnreleasedData")}
          </Badge>
        </Show>
      </div>
      <img src={LanguageIcon} class="hidden sm:block size-6" alt="" />
      <NativeSelect
        size="sm"
        value={locale()}
        onChange={(e) => setLocale(e.currentTarget.value as Locale)}
        aria-label={t("languageLabel")}
      >
        <NativeSelectOption value="zh-CN">
          {t("languageChinese")}
        </NativeSelectOption>
        <NativeSelectOption value="en">
          {t("languageEnglish")}
        </NativeSelectOption>
      </NativeSelect>
      <Show when={status().type !== "notLogin"}>
        <a
          href={paths.user(
            status().type === "guest" ? "guest" : String(status().id),
          )}
        >
          <Avatar>
            <AvatarImage src={avatarUrl()} alt={t("profile")} />
          </Avatar>
        </a>
        <Button
          aria-label={t("logout")}
          variant="destructive"
          onClick={() => {
            logout();
            navigate(paths());
          }}
        >
          <i class="i-mdi-logout" />
          <span class="hidden sm:inline">{t("logout")}</span>
        </Button>
      </Show>
    </header>
  );
}
