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

import { Button } from "#solid-ui/components/ui/button";
import { Input } from "#solid-ui/components/ui/input";
import { Spinner } from "#solid-ui/components/ui/spinner";
import { useI18n } from "../i18n";
import { createSignal, Show } from "solid-js";

export interface TextFieldEditProps {
  label: string;
  value: string;
  class?: string;
  placeholder?: string;
  disable?: boolean;
  onSave: (value: string) => boolean | Promise<boolean>;
  onCancel?: () => void;
}

export function TextFieldEdit(props: TextFieldEditProps) {
  const [editing, setEditing] = createSignal(false);
  const [uploading, setUploading] = createSignal(false);

  const { t } = useI18n();

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    const formData = new FormData(e.target as HTMLFormElement);
    const newValue = formData.get("name") as string;
    setUploading(true);
    const onSave = props.onSave;
    const success = await Promise.try(() => onSave(newValue)).finally(() =>
      setUploading(false),
    );
    if (success) {
      setEditing(false);
    }
  };

  return (
    <Show
      when={editing() && !props.disable}
      fallback={
        <div class="flex min-w-0 items-center gap-2">
          <h2 class={["truncate", props.class]}>{props.value}</h2>
          <Show when={!props.disable}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("editField", { field: props.label })}
              onClick={() => setEditing(true)}
            >
              <i class="i-mdi-square-edit-outline" />
            </Button>
          </Show>
        </div>
      }
    >
      <form onSubmit={submit} class="flex min-w-0 gap-1 md:gap-3">
        <Input
          type="text"
          required
          defaultValue={props.value}
          autofocus
          onFocus={(e) => e.currentTarget.select()}
          aria-label={props.label}
          name="name"
          class="md:w-50"
          placeholder={props.placeholder}
        />
        <Button
          type="submit"
          variant="success"
          aria-label={t("save")}
          disabled={uploading()}
        >
          <Show when={uploading()} fallback={t("save")}>
            <Spinner />
          </Show>
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            props.onCancel?.();
            setEditing(false);
          }}
        >
          {t("cancel")}
        </Button>
      </form>
    </Show>
  );
}
