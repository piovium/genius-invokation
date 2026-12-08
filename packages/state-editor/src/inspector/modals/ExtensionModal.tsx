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

import { Show } from "solid-js";
import type { ExpressiveJSONSchema } from "ya-json-schema-types";
import { useStateEditorContext } from "../../context";
import { setExtensionState } from "../../state/mutations";
import { EmptyState, FormRow } from "../../ui/Controls";
import { Modal } from "../../ui/Modal";
import { GroupedSection } from "../../ui/Surface";
import { JsonSchemaEditor } from "../JsonSchemaEditor";

export function ExtensionModal(props: { index: number }) {
  const { gameState, updateState, t } = useStateEditorContext();
  const extension = () => gameState().extensions[props.index];

  return (
    <Modal size="md" title={t("extensionDetailTitle")}>
      <Show
        when={extension()}
        fallback={<EmptyState title={t("extensionNotFound")} />}
      >
        {(resolved) => {
          const current = () => resolved();
          return (
            <div class="space-y-4">
              <GroupedSection title={t("basicInfo")}>
                <FormRow label={t("extensionId")}>
                  <span class="text-[13px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                    #{current().definition.id}
                  </span>
                </FormRow>
                <FormRow label={t("description")}>
                  <span class="text-[13px] text-[var(--gi-editor-text-secondary)]">
                    {current().definition.description || t("none")}
                  </span>
                </FormRow>
              </GroupedSection>

              <JsonSchemaEditor
                schema={current().definition.schema as ExpressiveJSONSchema}
                value={current().state}
                onChange={(value) => {
                  const index = props.index;
                  updateState((draft) =>
                    setExtensionState(draft, index, value),
                  );
                }}
              />
            </div>
          );
        }}
      </Show>
    </Modal>
  );
}
