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

import { Show, createMemo, createSignal } from "solid-js";
import { useStateEditorContext } from "../../context";
import { parseEditableSchema } from "../../state/schema";
import { Button, EmptyState, FormRow } from "../../ui/Controls";
import { Modal } from "../../ui/Modal";
import { RawJsonEditor } from "../../ui/RawJsonEditor";
import { GroupedSection } from "../../ui/Surface";
import { JsonSchemaEditor } from "../JsonSchemaEditor";

export function ExtensionModal(props: { extensionId: number }) {
  const { gameState, updateState, t } = useStateEditorContext();
  const [rawMode, setRawMode] = createSignal(false);
  const extension = () =>
    gameState().extensions.find(
      (item) => item.definition.id === props.extensionId,
    );

  return (
    <Modal size="md" title={t("extensionDetailTitle")} allowUndo>
      <Show
        when={extension()}
        fallback={<EmptyState title={t("extensionNotFound")} />}
      >
        {(current) => {
          const parsedSchema = createMemo(() =>
            parseEditableSchema(current().definition.schema),
          );
          const updateExtensionState = (value: unknown) => {
            const extensionId = props.extensionId;
            updateState((draft) => {
              const target = draft.extensions.find(
                (item) => item.definition.id === extensionId,
              );
              if (target) {
                target.state = value;
              }
            });
          };
          return (
            <div class="space-y-4">
              <GroupedSection
                title={t("basicInfo")}
                surface="subtle"
                headerRight={
                  parsedSchema().kind !== "raw" ? (
                    <Button
                      size="sm"
                      variant={rawMode() ? "accentSoft" : "subtle"}
                      onClick={() => setRawMode((prev) => !prev)}
                    >
                      {t("rawJson")}
                    </Button>
                  ) : undefined
                }
              >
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

              <Show
                when={!rawMode()}
                fallback={
                  <GroupedSection title={t("rawJson")} surface="subtle">
                    <RawJsonEditor
                      value={current().state}
                      onCommit={updateExtensionState}
                    />
                  </GroupedSection>
                }
              >
                <JsonSchemaEditor
                  schema={parsedSchema()}
                  value={current().state}
                  onChange={updateExtensionState}
                />
              </Show>
            </div>
          );
        }}
      </Show>
    </Modal>
  );
}
