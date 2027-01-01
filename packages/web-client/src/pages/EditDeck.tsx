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
import { Spinner } from "#solid-ui/components/ui/spinner";
import {
  createMemo,
  Errored,
  Loading,
  createSignal,
  Switch,
  Match,
  Show,
  onSettled,
  snapshot,
  untrack,
} from "solid-js";
import { Layout } from "../layouts/Layout";
import axios from "axios";
import type { Deck } from "@gi-tcg/typings";
import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { useParams, useSearchParams } from "@solidjs/router";
import { DeckBuilder } from "@gi-tcg/deck-builder";
import "@gi-tcg/deck-builder/style.css";
import { type DeckWithName, useGuestDecks } from "../guest";
import type { DeckInfo } from "./Decks";
import { useAuth } from "../auth";
import { copyShareCode, getErrorMessage } from "../utils";
import { useI18n } from "../i18n";
import { TextFieldEdit } from "../components/TextFieldEdit";

export default function EditDeck() {
  const params = useParams<{ id: string }>();
  const { t } = useI18n();
  const { status, loading, error } = useAuth();
  const owner = () => {
    const current = status();
    return current.type === "user"
      ? current.id
      : current.type === "guest" && "guest";
  };
  const authMessage = () => {
    if (loading()) {
      return t("loading");
    }
    const cause = error();
    return cause
      ? t("userInfoLoadFailed", { message: getErrorMessage(cause) })
      : t("notLoggedIn");
  };
  return (
    <Layout>
      <Show
        when={owner()}
        keyed
        fallback={<DeckLoadStatus message={authMessage()} />}
      >
        {(owner) => (
          <Show when={params.id} keyed>
            {(id) => (
              <Errored
                fallback={(err) => (
                  <DeckLoadStatus
                    message={t("loadFailed", {
                      message: getErrorMessage(err()),
                    })}
                  />
                )}
              >
                <Loading fallback={<DeckLoadStatus message={t("loading")} />}>
                  <DeckEditor id={id} guest={owner === "guest"} />
                </Loading>
              </Errored>
            )}
          </Show>
        )}
      </Show>
    </Layout>
  );
}

function DeckLoadStatus(props: { message: string }) {
  const { t } = useI18n();
  const [searchParams] = useSearchParams<{ name: string }>();
  return (
    <div class="container mx-auto px-2">
      <div class="flex items-center justify-between mb-3">
        <Show when={searchParams.name}>
          {(name) => <h2 class="text-xl md:text-2xl font-bold">{name()}</h2>}
        </Show>
        <Button
          variant="ghost"
          class="ml-auto"
          onClick={() => history.back()}
        >
          {t("back")}
        </Button>
      </div>
      <p>{props.message}</p>
    </div>
  );
}

interface DeckRouteProps {
  id: string;
  guest: boolean;
}

function DeckEditor(props: DeckRouteProps) {
  const { t, locale, assetsManager } = useI18n();
  const [guestDecks, { addGuestDeck, updateGuestDeck }] = useGuestDecks();
  const [searchParams, setSearchParams] = useSearchParams<{ name: string }>();
  const id = untrack(() => props.id);
  const isNew = id === "new";
  const deckId = Number(id);
  const initialDeck = createMemo<DeckWithName>(() => {
    if (isNew) {
      return {
        characters: new Array(3),
        cards: [],
        name: searchParams.name ?? t("newDeck"),
      };
    }
    if (props.guest) {
      const deck = guestDecks().find((d) => d.id === deckId);
      if (!deck) {
        throw new Error(t("deckNotFound"));
      }
      return snapshot(deck);
    }
    return axios.get<DeckInfo>(`decks/${deckId}`).then(({ data }) => data);
  });
  // Seed the editable draft once for this route and owner.
  const [deckName, setDeckName] = createSignal(() => untrack(initialDeck).name);
  const [deckValue, setDeckValue] = createSignal<Deck>(() =>
    untrack(initialDeck),
  );
  const [uploading, setUploading] = createSignal(false);
  const [uploadDone, setUploadDone] = createSignal(false);
  onSettled(() => {
    if (!isNew && searchParams.name) {
      setSearchParams({ name: null }, { replace: true });
    }
  });
  const [dirty, setDirty] = createSignal(false);

  const navigateBack = async () => {
    if (
      dirty() &&
      window.confirm(t("unsavedChangesConfirm")) &&
      !(await saveDeck())
    ) {
      return;
    }
    history.back();
  };

  const importCode = () => {
    const input = window.prompt(t("inputShareCode"));
    if (input === null) {
      return;
    }
    try {
      const deck = DEFAULT_ASSETS_MANAGER.decode(input);
      setDeckValue(deck);
      setDirty(true);
    } catch (e) {
      if (e instanceof Error) {
        window.alert(e.message);
      }
      console.error(e);
    }
  };

  const exportCode = async () => {
    try {
      const deck = deckValue();
      const code = DEFAULT_ASSETS_MANAGER.encode(deck);
      await copyShareCode(code, t);
    } catch (e) {
      if (e instanceof Error) {
        window.alert(e.message);
      }
      console.error(e);
    }
  };

  const saveName = async (newName: string) => {
    try {
      if (!isNew) {
        if (props.guest) {
          await updateGuestDeck(deckId, { name: newName });
        } else {
          await axios.patch(`decks/${deckId}`, { name: newName });
        }
      }
      setDeckName(newName);
      return true;
    } catch (error) {
      alert(getErrorMessage(error));
      return false;
    }
  };

  const saveDeck = async () => {
    const deckInfo = { ...deckValue(), name: deckName() };
    try {
      setUploading(true);
      if (isNew) {
        if (props.guest) {
          await addGuestDeck(deckInfo);
        } else {
          await axios.post("decks", deckInfo);
        }
        setDirty(false);
      } else {
        if (props.guest) {
          await updateGuestDeck(deckId, deckInfo);
        } else {
          await axios.patch(`decks/${deckId}`, deckInfo);
        }
        setDirty(false);
        setUploadDone(true);
        setTimeout(() => setUploadDone(false), 500);
      }
      return true;
    } catch (error) {
      alert(getErrorMessage(error));
      return false;
    } finally {
      setUploading(false);
    }
  };

  const saveAndReturn = async () => {
    if ((await saveDeck()) && isNew) {
      history.back();
    }
  };

  return (
    <div class="container mx-auto h-full flex flex-col px-2 @container">
      <div class="flex flex-row flex-wrap items-center gap-1 md:gap-3 mb-3 md:mb-5 shrink-0">
        <TextFieldEdit
          value={deckName()}
          label={t("deckName")}
          class="text-xl md:text-2xl font-bold "
          onSave={saveName}
        />
        <div class="flex flex-wrap grow gap-1 md:gap-3">
          <Button variant="outline" onClick={importCode}>
            {t("importShareCode")}
          </Button>
          <Button variant="outline" onClick={exportCode}>
            {t("generateShareCode")}
          </Button>
          <Button
            variant="success"
            aria-label={t("saveDeck")}
            aria-busy={uploading() ? "true" : "false"}
            disabled={uploading()}
            onClick={saveAndReturn}
          >
            <Switch>
              <Match when={uploading()}>
                <Spinner />
              </Match>
              <Match when={uploadDone()}>
                <i class="i-mdi-check" />
              </Match>
              <Match when={true}>{t("saveDeck")}</Match>
            </Switch>
          </Button>
          <span class="flex-grow" />
          <Button variant="ghost" onClick={() => navigateBack()}>
            {t("back")}
          </Button>
        </div>
      </div>
      <DeckBuilder
        class={`h-[calc(100dvh-9rem)] @3xl:h-auto w-full flex-grow min-h-0`}
        assetsManager={assetsManager()}
        locale={locale()}
        deck={deckValue()}
        onChangeDeck={(v) => (setDeckValue(v), setDirty(true))}
      />
    </div>
  );
}
