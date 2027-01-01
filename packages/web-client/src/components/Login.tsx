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

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "#solid-ui/components/ui/dialog";
import { Button } from "#solid-ui/components/ui/button";
import { ButtonGroup } from "#solid-ui/components/ui/button-group";
import { Input } from "#solid-ui/components/ui/input";
import { Separator } from "#solid-ui/components/ui/separator";
import { createSignal } from "solid-js";
import { GITHUB_AUTH_REDIRECT_URL } from "../config";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";

export function Login() {
  const CLIENT_ID = "Iv23liMGX6EkkrfUax8B";
  const REDIRECT_URL = encodeURIComponent(GITHUB_AUTH_REDIRECT_URL);
  const { loginGuest } = useAuth();
  const { t } = useI18n();

  const [guestNameValid, setGuestNameValid] = createSignal(false);

  const githubLogin = () => {
    const popup = window.open(
      `https://github.com/login/oauth/authorize?client_id=${CLIENT_ID}&redirect_uri=${REDIRECT_URL}`,
      "githubOAuth",
      "popup,width=600,height=700",
    );
    if (!popup) {
      window.alert(t("allowPopup"));
      return;
    }
    window.githubOAuthPopup = popup;
  };

  const guestLogin = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const name = form.get("guestName") as string;
    loginGuest(name);
  };

  return (
    <div class="w-full max-w-80 flex flex-col items-stretch text-xl my-8 gap-10">
      <Button size="lg" class="bg-gray-900 hover:bg-gray-800" onClick={githubLogin}>
        <i class="block i-mdi-github" />
        <span>{t("recommendGithubLogin")}</span>
      </Button>
      <Separator />
      <div class="flex flex-col gap-1">
        <p class="text-gray-500 text-sm">
          {t("continueAsGuest")}{" "}
          <Dialog>
            <DialogTrigger
              render={(part) => (
                <Button {...part} variant="link" class="h-auto p-0" />
              )}
            >
              {t("guestIdentity")}
            </DialogTrigger>
            <DialogContent closeLabel={t("close")}>
              <DialogHeader>
                <DialogTitle>{t("guestIdentity")}</DialogTitle>
                <DialogDescription class="whitespace-pre-line">
                  {t("guestModeHint")}
                </DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>{" "}
          {t("continueSuffix")}
        </p>
        <form onSubmit={guestLogin}>
          <ButtonGroup class="w-full" aria-label={t("guestIdentity")}>
            <Input
              type="text"
              aria-label={t("nickname")}
              name="guestName"
              maxlength={64}
              placeholder={t("guestNamePlaceholder")}
              pattern=".*[^\s].*"
              onInput={(e) => setGuestNameValid(e.target.checkValidity())}
              autofocus
              required
            />
            <Button type="submit" disabled={!guestNameValid()}>
              <span>{t("confirm")}</span>
            </Button>
          </ButtonGroup>
        </form>
      </div>
    </div>
  );
}
