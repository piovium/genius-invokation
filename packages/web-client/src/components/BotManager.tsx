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
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#solid-ui/components/ui/dialog";
import { Input } from "#solid-ui/components/ui/input";
import { Label } from "#solid-ui/components/ui/label";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  refresh,
  Show,
} from "solid-js";
import axios from "axios";
import { useI18n } from "../i18n";
import { getErrorMessage } from "../utils";

interface OwnedBot {
  id: number;
  name: string;
  description: string;
  config: object | null;
}

export function BotManager() {
  const { t } = useI18n();
  const bots = createMemo(() =>
    // TODO: paging
    axios
      .get<{ data: OwnedBot[] }>("bots", { params: { scope: "mine", take: 100 } })
      .then((res) => res.data.data),
  );
  const [editing, setEditing] = createSignal<OwnedBot | "new">();
  const [key, setKey] = createSignal<string>();
  const [copied, setCopied] = createSignal(false);
  const [busy, setBusy] = createSignal(false);

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(key()!);
      setCopied(true);
    } catch (error) {
      alert(getErrorMessage(error));
    }
  };

  const update = async (operation: () => Promise<void>) => {
    setBusy(true);
    try {
      await operation();
      setEditing();
      void refresh(bots);
    } catch (error) {
      alert(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="w-full space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="font-bold">{t("botManagement")}</h3>
        <Button size="sm" disabled={busy()} onClick={() => setEditing("new")}>
          <i class="i-mdi-plus" />
          {t("newBot")}
        </Button>
      </div>
      <Errored
        fallback={(err) => t("loadFailed", { message: getErrorMessage(err()) })}
      >
        <Loading fallback={t("loading")}>
          <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-3">
            <For
              each={bots()}
              fallback={
                <p class="text-sm text-muted-foreground">{t("noBots")}</p>
              }
            >
              {(bot) => (
                <article class="min-w-0 rounded-xl border p-3 text-sm">
                  <div class="flex items-center gap-1">
                    <strong class="mr-auto break-all">{bot.name}</strong>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title={t("editBot")}
                      aria-label={t("editBot")}
                      disabled={busy()}
                      onClick={() => setEditing(bot)}
                    >
                      <i class="i-mdi-pencil" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title={t("rotateKey")}
                      aria-label={t("rotateKey")}
                      disabled={busy()}
                      onClick={() => {
                        if (
                          confirm(t("rotateKeyConfirm", { name: bot.name }))
                        ) {
                          void update(async () => {
                            const { data } = await axios.post<{
                              apiKey: string;
                            }>(`bots/${bot.id}/rotate-key`);
                            setKey(data.apiKey);
                          });
                        }
                      }}
                    >
                      <i class="i-mdi-key-variant" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="destructive"
                      title={t("deleteBot")}
                      aria-label={t("deleteBot")}
                      disabled={busy()}
                      onClick={() => {
                        if (
                          confirm(t("deleteBotConfirm", { name: bot.name }))
                        ) {
                          void update(async () => {
                            await axios.delete(`bots/${bot.id}`);
                          });
                        }
                      }}
                    >
                      <i class="i-mdi-delete" />
                    </Button>
                  </div>
                  <div class="flex items-center gap-2 text-xs text-muted-foreground">
                    ID: {bot.id}
                    <span class={bot.config ? "text-success" : ""}>
                      {bot.config ? t("botActive") : t("botInactive")}
                    </span>
                  </div>
                  <p class="mt-2 break-all whitespace-pre-wrap">
                    {bot.description}
                  </p>
                </article>
              )}
            </For>
          </div>
        </Loading>
      </Errored>
      <Dialog
        open={!!editing()}
        onOpenChange={(open) => {
          if (!open && !busy()) {
            setEditing();
          }
        }}
      >
        <DialogContent closeLabel={t("close")}>
          <Show when={editing()} keyed>
            {(bot) => (
              <form
                class="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const body = Object.fromEntries(
                    new FormData(event.currentTarget),
                  );
                  void update(async () => {
                    if (bot === "new") {
                      const { data } = await axios.post<{ apiKey: string }>(
                        "bots",
                        body,
                      );
                      setKey(data.apiKey);
                    } else {
                      await axios.patch(`bots/${bot.id}`, body);
                    }
                  });
                }}
              >
                <DialogHeader>
                  <DialogTitle>
                    {bot === "new" ? t("newBot") : t("editBot")}
                  </DialogTitle>
                </DialogHeader>
                <Label for="bot-name">{t("botName")}</Label>
                <Input
                  id="bot-name"
                  name="name"
                  required
                  maxlength={64}
                  defaultValue={bot === "new" ? "" : bot.name}
                />
                <Label for="bot-description">{t("botDescription")}</Label>
                <Input
                  id="bot-description"
                  name="description"
                  maxlength={256}
                  defaultValue={bot === "new" ? "" : bot.description}
                />
                <DialogFooter>
                  <DialogClose
                    render={(part) => <Button {...part} variant="secondary" />}
                  >
                    {t("cancel")}
                  </DialogClose>
                  <Button type="submit" disabled={busy()}>
                    {t("save")}
                  </Button>
                </DialogFooter>
              </form>
            )}
          </Show>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!key()}
        onOpenChange={(open) => {
          if (!open) {
            setKey();
            setCopied(false);
          }
        }}
      >
        <DialogContent closeLabel={t("close")}>
          <DialogHeader>
            <DialogTitle>{t("botKey")}</DialogTitle>
          </DialogHeader>
          <p>{t("botKeyHint")}</p>
          <code class="break-all select-all">{key()}</code>
          <DialogFooter>
            <DialogClose
              render={(part) => <Button {...part} variant="secondary" />}
            >
              {t("close")}
            </DialogClose>
            <Button onClick={copyKey}>
              {copied() ? t("keyCopied") : t("copyKey")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
