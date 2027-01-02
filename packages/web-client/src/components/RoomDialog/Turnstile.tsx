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
import { createMemo, Errored, Loading, onSettled, Show } from "solid-js";
import { serverConfig } from "../../config";
import { useI18n } from "../../i18n";

const {
  origin: TURNSTILE_ORIGIN = "https://challenges.cloudflare.com",
  siteKey: TURNSTILE_SITE_KEY = import.meta.env.DEV
    ? "1x00000000000000000000AA"
    : "",
} = serverConfig.turnstile ?? {};

async function loadTurnstile() {
  const script = document.createElement("script");
  const { resolve, reject, promise } = Promise.withResolvers<void>();
  script.addEventListener("load", () => resolve());
  script.addEventListener("error", () =>
    reject(new Error("Failed to load Turnstile script")),
  );
  script.src = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js`;
  document.head.appendChild(script);
  await promise;
  if (!turnstile) {
    throw new Error("Turnstile script loaded but turnstile is undefined");
  }
  return turnstile;
}

let turnstilePromise: Promise<typeof turnstile> | null = null;

function getTurnstile() {
  return (turnstilePromise ??= loadTurnstile());
}

export function preloadTurnstile() {
  if (TURNSTILE_SITE_KEY) {
    getTurnstile().catch(() => {
      // Let dialog retry
      turnstilePromise = null;
    });
  }
}

export interface TurnstileVerification {
  token: string;
  reset: () => void;
}

interface TurnstileProps {
  onChange: (verification?: TurnstileVerification) => void;
}

export function Turnstile(props: TurnstileProps) {
  const { t } = useI18n();
  const turnstileSdk = createMemo(getTurnstile);

  return (
    <div class="flex items-center h-17">
      <Errored
        fallback={() => (
          <Button variant="destructive" onClick={() => location.reload()}>
            {t("reloadTurnstile")}
          </Button>
        )}
      >
        <Loading fallback={<Spinner class="w-6 h-6" />}>
          <Show when={turnstileSdk()} keyed>
            {(sdk) => <TurnstileWidget sdk={sdk} onChange={props.onChange} />}
          </Show>
        </Loading>
      </Errored>
    </div>
  );
}

function TurnstileWidget(props: TurnstileProps & { sdk: typeof turnstile }) {
  let container!: HTMLDivElement;
  onSettled(() => {
    const sdk = props.sdk;
    const reset = () => {
      props.onChange();
      sdk.reset(container);
    };
    const id = sdk.render(container, {
      sitekey: TURNSTILE_SITE_KEY,
      size: "normal",
      callback: (token) => props.onChange({ token, reset }),
      retry: "never",
      "refresh-expired": "never",
      "refresh-timeout": "never",
      "error-callback": reset,
      "expired-callback": reset,
      "timeout-callback": reset,
    });
    if (!id) {
      throw new Error("Failed to render Turnstile widget");
    }
    return () => {
      props.onChange();
      sdk.remove(id);
    };
  });
  return <div ref={container} class="empty:hidden" />;
}
