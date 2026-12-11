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
import { useStateEditorContext } from "../context";
import { formatEntityTypeLabel } from "../i18n";
import { getDefinitionName, getImageUrl } from "../state/catalog";
import {
  addAttachment,
  getAttachment,
  getEntity,
  removeAttachment,
  reorderAttachment,
} from "../state/ops";
import {
  AddRowButton,
  Button,
  EmptyState,
  FormRow,
  GroupedSection,
  NumberStepper,
} from "../ui/Controls";
import { Modal, useModalContext } from "../ui/Dialog";
import { ArrowDownIcon, ArrowUpIcon, TrashIcon } from "../ui/Icons";
import {
  applyDragImage,
  computeInsertIndex,
  createInsertDropHandlers,
  isNoDragTarget,
} from "../ui/dnd";
import { CatalogPickerModal } from "./CatalogPickerModal";

export function DetailModal(
  props:
    | { readonly kind: "entity"; readonly entityId: number }
    | { readonly kind: "attachment"; readonly attachmentId: number },
) {
  const { gameState, updateState, dragItem, setDragItem, openModal, locale, t } =
    useStateEditorContext();
  const { close } = useModalContext();

  const item = createMemo(() =>
    props.kind === "entity"
      ? getEntity(gameState(), props.entityId)
      : getAttachment(gameState(), props.attachmentId),
  );

  const entityItem = () =>
    props.kind === "entity" ? getEntity(gameState(), props.entityId) : null;

  const variableEntries = createMemo(() => {
    const current = item();
    if (!current) {
      return [];
    }
    const keys = new Set([
      ...Object.keys(current.definition.varConfigs),
      ...Object.keys(current.variables),
    ]);
    return Array.from(keys).map((key) => ({
      key,
      value: current.variables[key],
      config: current.definition.varConfigs[key],
    }));
  });

  const setVar = (key: string, value: number) => {
    const kind = props.kind;
    const targetId = kind === "entity" ? props.entityId : props.attachmentId;
    updateState(
      (draft) => {
        const target =
          kind === "entity"
            ? getEntity(draft, targetId)
            : getAttachment(draft, targetId);
        if (!target) {
          return false;
        }
        (target.variables as Record<string, number>)[key] = value;
      },
      { coalesceKey: `${kind}:${targetId}:var:${key}` },
    );
  };

  return (
    <Show
      when={item()}
      fallback={
        <Modal
          title={t("entityNotFound")}
          size="sm"
          footer={<Button onClick={close}>{t("close")}</Button>}
        >
          <EmptyState title={t("entityNotFound")} />
        </Modal>
      }
    >
      {(current) => {
        const title = () => getDefinitionName(current().definition, locale());
        const subtitle = () => {
          const def = current().definition;
          const typeLabel =
            props.kind === "attachment"
              ? t("attachmentTypeLabel")
              : formatEntityTypeLabel(
                  (def as { readonly type: "support" | "summon" | "combatStatus" | "status" | "equipment" | "eventCard" }).type,
                  t,
                );
          return `${typeLabel} · #${current().id} · Def ${def.id}`;
        };

        const isIconOnly = () => {
          const def = current().definition;
          return (
            props.kind === "attachment" ||
            def.type === "status" ||
            def.type === "combatStatus"
          );
        };

        return (
          <Modal
            title={title()}
            subtitle={subtitle()}
            size="md"
            footer={<Button variant="primary" onClick={close}>{t("done")}</Button>}
          >
            <div class="space-y-4">
              <div class="flex items-center gap-3 p-3 rounded-[12px] bg-[var(--gi-editor-surface)] border border-[var(--gi-editor-border)]">
                <img
                  src={getImageUrl(
                    current().definition,
                    isIconOnly() ? "icon" : "card",
                  )}
                  alt={title()}
                  class={
                    isIconOnly()
                      ? "w-12 h-12 rounded-[8px] object-contain bg-black/20 shrink-0"
                      : "w-14 aspect-[7/12] rounded-[6px] object-cover border border-[var(--gi-editor-border)] shrink-0"
                  }
                />
                <div class="min-w-0">
                  <div title={title()} class="text-[14px] font-semibold truncate">
                    {title()}
                  </div>
                  <div title={subtitle()} class="text-[12px] text-[var(--gi-editor-text-secondary)] truncate">
                    {subtitle()}
                  </div>
                </div>
              </div>

              <GroupedSection title={t("variablesTitle")}>
                <Show
                  when={variableEntries().length > 0}
                  fallback={<EmptyState title={t("noVariables")} />}
                >
                  <For each={variableEntries()}>
                    {(entry) => (
                      <FormRow
                        label={entry.key}
                        description={
                          entry.config
                            ? `${entry.config.lowerBound} .. ${entry.config.upperBound}`
                            : undefined
                        }
                      >
                        <NumberStepper
                          ariaLabel={entry.key}
                          value={entry.value}
                          min={entry.config?.lowerBound}
                          max={entry.config?.upperBound}
                          onChange={(val) => setVar(entry.key, val)}
                        />
                      </FormRow>
                    )}
                  </For>
                </Show>
              </GroupedSection>

              <Show when={entityItem()}>
                {(entity) => (
                  <GroupedSection title={t("attachmentsTitle")}>
                    <Show
                      when={entity().attachments.length > 0}
                      fallback={<EmptyState title={t("noAttachments")} />}
                    >
                      <div class="divide-y divide-[var(--gi-editor-separator)]">
                        <For each={entity().attachments}>
                          {(attachment, index) => {
                            const isDraggingSelf = () => {
                              const active = dragItem();
                              return Boolean(
                                active &&
                                  active.kind === "attachment" &&
                                  active.entityId === entity().id &&
                                  active.index === index(),
                              );
                            };
                            const attachDrop = createInsertDropHandlers({
                              axis: "vertical",
                              dragItem,
                              setDragItem,
                              canAccept: (item) =>
                                item.kind === "attachment" &&
                                item.entityId === entity().id &&
                                item.index !== index(),
                              onDrop: (item, position) => {
                                if (item.kind !== "attachment") {
                                  return;
                                }
                                const entityId = entity().id;
                                const toIndex = computeInsertIndex(
                                  item.index,
                                  index(),
                                  position,
                                  true,
                                );
                                updateState((draft) => {
                                  reorderAttachment(
                                    draft,
                                    entityId,
                                    item.index,
                                    toIndex,
                                  );
                                });
                              },
                            });
                            return (
                              <div
                                draggable="true"
                                onDragStart={(e) => {
                                  if (isNoDragTarget(e.target)) {
                                    e.preventDefault();
                                    return;
                                  }
                                  if (e.dataTransfer) {
                                    e.dataTransfer.effectAllowed = "move";
                                    e.dataTransfer.setData(
                                      "text/plain",
                                      String(attachment.id),
                                    );
                                  }
                                  applyDragImage(e, e.currentTarget);
                                  setDragItem({
                                    kind: "attachment",
                                    entityId: entity().id,
                                    index: index(),
                                  });
                                }}
                                onDragEnd={() => setDragItem(null)}
                                onDragEnter={attachDrop.onDragEnter}
                                onDragOver={attachDrop.onDragOver}
                                onDragLeave={attachDrop.onDragLeave}
                                onDrop={attachDrop.onDrop}
                                class={[
                                  "gi-entity-row px-3.5 py-2 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing hover:bg-[var(--gi-editor-control-bg)]/45 transition",
                                  isDraggingSelf() ? "gi-dragging" : "",
                                  attachDrop.insertClass(),
                                ]}
                              >
                                <div
                                  role="button"
                                  tabindex={0}
                                  onClick={() =>
                                    openModal(() => (
                                      <DetailModal
                                        kind="attachment"
                                        attachmentId={attachment.id}
                                      />
                                    ))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      openModal(() => (
                                        <DetailModal
                                          kind="attachment"
                                          attachmentId={attachment.id}
                                        />
                                      ));
                                    }
                                  }}
                                  class="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer hover:opacity-80"
                                >
                                  <img
                                    src={getImageUrl(attachment.definition, "icon")}
                                    alt=""
                                    draggable="false"
                                    class="w-8 h-8 rounded-[6px] object-contain bg-black/15 shrink-0"
                                  />
                                  <div class="min-w-0">
                                    <div
                                      title={getDefinitionName(
                                        attachment.definition,
                                        locale(),
                                      )}
                                      class="text-[13px] font-medium truncate"
                                    >
                                      {getDefinitionName(
                                        attachment.definition,
                                        locale(),
                                      )}
                                    </div>
                                    <div class="text-[11px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                                      #{attachment.id}
                                    </div>
                                  </div>
                                </div>
                                <div class="flex items-center gap-1 shrink-0">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={index() === 0}
                                    aria-label={t("moveUpTitle")}
                                    title={t("moveUpTitle")}
                                    onClick={() => {
                                      const entityId = entity().id;
                                      const idx = index();
                                      updateState((draft) => {
                                        reorderAttachment(
                                          draft,
                                          entityId,
                                          idx,
                                          idx - 1,
                                        );
                                      });
                                    }}
                                  >
                                    <ArrowUpIcon />
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={
                                      index() >= entity().attachments.length - 1
                                    }
                                    aria-label={t("moveDownTitle")}
                                    title={t("moveDownTitle")}
                                    onClick={() => {
                                      const entityId = entity().id;
                                      const idx = index();
                                      updateState((draft) => {
                                        reorderAttachment(
                                          draft,
                                          entityId,
                                          idx,
                                          idx + 1,
                                        );
                                      });
                                    }}
                                  >
                                    <ArrowDownIcon />
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    aria-label={t("remove")}
                                    title={t("remove")}
                                    onClick={() => {
                                      const entityId = entity().id;
                                      const idx = index();
                                      updateState((draft) => {
                                        removeAttachment(draft, entityId, idx);
                                      });
                                    }}
                                  >
                                    <TrashIcon class="text-[var(--gi-editor-danger-text)]" />
                                  </Button>
                                </div>
                              </div>
                            );
                          }}
                        </For>
                      </div>
                    </Show>
                    <AddRowButton
                      label={t("addAttachment")}
                      onClick={() => {
                        const targetEntityId = entity().id;
                        openModal(() => (
                          <CatalogPickerModal
                            kind="attachment"
                            title={t("addAttachment")}
                            onSelect={(def) => {
                              updateState((draft) => {
                                addAttachment(draft, targetEntityId, def);
                              });
                            }}
                          />
                        ));
                      }}
                    />
                  </GroupedSection>
                )}
              </Show>
            </div>
          </Modal>
        );
      }}
    </Show>
  );
}
