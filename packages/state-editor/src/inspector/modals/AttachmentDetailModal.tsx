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

import { For, Show, createMemo } from "solid-js";
import { useStateEditorContext } from "../../context";
import { getImageUrl } from "../../state/assets";
import {
  getDefinitionName,
  getEntityVisibleVarBadges,
} from "../../state/catalog";
import { getAttachment } from "../../state/lookup";
import { setAttachmentVariable } from "../../state/mutations";
import { Badge, EmptyState } from "../../ui/Controls";
import { Modal } from "../../ui/Modal";
import { GroupedSection } from "../../ui/Surface";
import { VariableGrid } from "../VariableGrid";

export function AttachmentDetailModal(props: { attachmentId: number }) {
  const { gameState, updateState, locale, t } = useStateEditorContext();
  const attachment = createMemo(() =>
    getAttachment(gameState(), props.attachmentId),
  );

  return (
    <Modal
      size="md"
      title={t("attachmentDetailTitle", {
        target: attachment()
          ? getDefinitionName(attachment()?.definition, locale())
          : `#${props.attachmentId}`,
      })}
    >
      <Show
        when={attachment()}
        fallback={<EmptyState title={t("attachmentNotFound")} />}
      >
        {(resolved) => {
          const current = () => resolved();
          const name = () =>
            getDefinitionName(current().definition, locale());
          return (
            <div class="flex flex-col sm:flex-row gap-4 items-start">
              <div class="w-full sm:w-40 shrink-0 rounded-[12px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] p-3 flex flex-col items-center text-center gap-2">
                <img
                  src={getImageUrl(current().definition, "icon")}
                  alt={name()}
                  class="w-16 h-16 rounded-[8px] object-cover border border-[var(--gi-editor-border)] block"
                />
                <div class="text-[13px] font-semibold text-[var(--gi-editor-text)]">
                  {name()}
                </div>
                <div class="text-[11px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                  ID {current().id}
                </div>
                <Show when={getEntityVisibleVarBadges(current()).length > 0}>
                  <div class="flex flex-wrap justify-center gap-1">
                    <For each={getEntityVisibleVarBadges(current())}>
                      {(badge) => <Badge tone="accent">{badge}</Badge>}
                    </For>
                  </div>
                </Show>
              </div>

              <div class="flex-1 min-w-0 w-full">
                <GroupedSection title={t("variableEdit")}>
                  <VariableGrid
                    entries={Object.entries(current().variables)}
                    onChange={(key, value) => {
                      const id = current().id;
                      updateState((draft) =>
                        setAttachmentVariable(draft, id, key, value),
                      );
                    }}
                  />
                </GroupedSection>
              </div>
            </div>
          );
        }}
      </Show>
    </Modal>
  );
}
