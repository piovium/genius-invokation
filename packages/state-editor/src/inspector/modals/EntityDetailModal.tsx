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

import { For, Show, createMemo, createSignal } from "solid-js";
import type { AttachmentDefinition, EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { getImageUrl, matchesSearch } from "../../state/assets";
import {
  getDefinitionName,
  getDefinitionTypeLabel,
  getEntityVisibleVarBadges,
} from "../../state/catalog";
import { getEntity } from "../../state/lookup";
import {
  computeReorderDelta,
  findDuplicateDefinitionIndex,
} from "../../state/rules";
import type { EditorEntityArea, PlayerIndex } from "../../state/types";
import { Badge, EmptyState, SearchInput } from "../../ui/Controls";
import { EntityRow } from "../../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon } from "../../ui/Icons";
import { ConfirmModal, Modal } from "../../ui/Modal";
import { GroupedSection } from "../../ui/Surface";
import { VariableGrid } from "../VariableGrid";
import { AttachmentDetailModal } from "./AttachmentDetailModal";

export function EntityDetailModal(props: {
  who: PlayerIndex;
  area: EditorEntityArea;
  entityId: number;
}) {
  const { gameState, dispatch, openModal, catalog, locale, t } =
    useStateEditorContext();
  const [query, setQuery] = createSignal("");

  const entity = createMemo(() => getEntity(gameState(), props.entityId));
  const allowAttachments = () =>
    props.area === "hands" || props.area === "pile";

  const filteredAttachments = createMemo(() =>
    catalog().attachments.filter((option) => matchesSearch(option, query())),
  );

  const handleAddAttachment = (
    current: EntityState,
    definition: AttachmentDefinition,
  ) => {
    const currentLocale = locale();
    const duplicateIndex = findDuplicateDefinitionIndex(
      current.attachments,
      definition.id,
    );
    if (duplicateIndex !== -1) {
      openModal(() => (
        <ConfirmModal
          title={t("duplicateAttachmentTitle")}
          message={t("duplicateAttachmentMessage", {
            name: getDefinitionName(definition, currentLocale),
          })}
          confirmText={t("confirmOverride")}
          onConfirm={() => {
            const liveEntity = getEntity(gameState(), current.id);
            if (!liveEntity) {
              return;
            }
            const liveDuplicateIndex = findDuplicateDefinitionIndex(
              liveEntity.attachments,
              definition.id,
            );
            if (liveDuplicateIndex !== -1) {
              dispatch({
                type: "replaceAttachment",
                entityId: current.id,
                index: liveDuplicateIndex,
                definition,
              });
            } else {
              dispatch({
                type: "addAttachment",
                entityId: current.id,
                definition,
              });
            }
          }}
        />
      ));
      return;
    }
    dispatch({
      type: "addAttachment",
      entityId: current.id,
      definition,
    });
  };

  return (
    <Modal
      size="lg"
      title={t("entityDetailTitle", {
        target: entity()
          ? getDefinitionName(entity()?.definition, locale())
          : `#${props.entityId}`,
      })}
    >
      <Show
        when={entity()}
        fallback={<EmptyState title={t("entityNotFound")} />}
      >
        {(resolved) => {
          const current = () => resolved();
          const imageMode = () =>
            current().definition.type === "status" ||
            current().definition.type === "combatStatus"
              ? "icon"
              : "card";
          const name = () =>
            getDefinitionName(current().definition, locale());

          return (
            <div class="space-y-5">
              <div class="flex flex-col sm:flex-row gap-5 items-start">
                <div class="w-full sm:w-44 shrink-0 rounded-[10px] bg-[var(--gi-editor-zone-bg)] p-3 flex flex-col items-center text-center gap-2">
                  <div
                    class={[
                      "overflow-hidden rounded-[8px] border border-[var(--gi-editor-border)]",
                      imageMode() === "icon"
                        ? "w-16 h-16"
                        : props.area === "supports" || props.area === "summons"
                          ? "w-28 aspect-[28/33]"
                          : "w-28 aspect-[7/12]",
                    ]}
                  >
                    <img
                      src={getImageUrl(current().definition, imageMode())}
                      alt={name()}
                      class="w-full h-full object-cover object-center block"
                    />
                  </div>
                  <div class="text-[13px] font-semibold text-[var(--gi-editor-text)]">
                    {name()}
                  </div>
                  <div class="text-[11px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                    {getDefinitionTypeLabel(current().definition, t)} · ID{" "}
                    {current().id}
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
                  <GroupedSection title={t("variableEdit")} surface="subtle">
                    <VariableGrid
                      entries={Object.entries(current().variables)}
                      onChange={(key, value) =>
                        dispatch({
                          type: "setStateVariable",
                          targetId: current().id,
                          key,
                          value,
                        })
                      }
                    />
                  </GroupedSection>
                </div>
              </div>

              <Show when={allowAttachments()}>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <GroupedSection title={t("addAttachment")} surface="subtle">
                    <div class="space-y-3">
                      <SearchInput
                        value={query()}
                        onInput={setQuery}
                        onEnter={() => {
                          const first = filteredAttachments()[0];
                          if (first) {
                            handleAddAttachment(current(), first.definition);
                            setQuery("");
                          }
                        }}
                        placeholder={t("attachmentSearchPlaceholder")}
                      />
                      <div class="h-60 overflow-y-auto pr-1 gi-editor-scroll">
                        <div class="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
                          <For each={filteredAttachments()}>
                            {(option) => (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddAttachment(
                                    current(),
                                    option.definition,
                                  )
                                }
                                class="flex flex-col items-center gap-1 p-2 rounded-[9px] bg-[var(--gi-editor-surface)] border border-[var(--gi-editor-border)] hover:border-[var(--gi-editor-accent)] hover:bg-[var(--gi-editor-accent-soft)] transition text-center cursor-pointer"
                              >
                                <img
                                  src={getImageUrl(option, "icon")}
                                  alt={option.name}
                                  class="w-10 h-10 rounded-[6px] object-cover object-center block"
                                  loading="lazy"
                                />
                                <div class="text-[11px] font-medium text-[var(--gi-editor-text)] truncate w-full">
                                  {option.name}
                                </div>
                                <div class="text-[10px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                                  #{option.id}
                                </div>
                              </button>
                            )}
                          </For>
                        </div>
                      </div>
                    </div>
                  </GroupedSection>

                  <GroupedSection
                    title={t("existingAttachments", {
                      count: current().attachments.length,
                    })}
                    surface="subtle"
                  >
                    <div class="max-h-[284px] overflow-y-auto gi-editor-scroll">
                      <Show
                        when={current().attachments.length > 0}
                        fallback={<EmptyState title={t("noAttachments")} />}
                      >
                        <For each={current().attachments}>
                          {(attachment, index) => (
                            <EntityRow
                              imageSrc={getImageUrl(
                                attachment.definition,
                                "icon",
                              )}
                              imageMode="icon"
                              title={getDefinitionName(
                                attachment.definition,
                                locale(),
                              )}
                              subtitle={t("defType.attachment")}
                              tags={getEntityVisibleVarBadges(attachment)}
                              onInspect={() =>
                                openModal(() => (
                                  <AttachmentDetailModal
                                    attachmentId={attachment.id}
                                  />
                                ))
                              }
                              dragItem={{
                                kind: "attachment",
                                entityId: current().id,
                                index: index(),
                              }}
                              canAcceptReorder={(item) =>
                                item.kind === "attachment" &&
                                item.entityId === current().id &&
                                item.index !== index()
                              }
                              onReorderDrop={(item, position) => {
                                if (item.kind !== "attachment") {
                                  return;
                                }
                                const delta = computeReorderDelta(
                                  item.index,
                                  index(),
                                  position,
                                );
                                if (delta !== 0) {
                                  dispatch({
                                    type: "moveAttachment",
                                    entityId: current().id,
                                    index: item.index,
                                    delta,
                                  });
                                }
                              }}
                              actions={[
                                {
                                  label: t("moveUp"),
                                  icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
                                  title: t("moveUpTitle"),
                                  disabled: index() === 0,
                                  onClick: () =>
                                    dispatch({
                                      type: "moveAttachment",
                                      entityId: current().id,
                                      index: index(),
                                      delta: -1,
                                    }),
                                },
                                {
                                  label: t("moveDown"),
                                  icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
                                  title: t("moveDownTitle"),
                                  disabled:
                                    index() >=
                                    current().attachments.length - 1,
                                  onClick: () =>
                                    dispatch({
                                      type: "moveAttachment",
                                      entityId: current().id,
                                      index: index(),
                                      delta: 1,
                                    }),
                                },
                                {
                                  label: t("edit"),
                                  tone: "accent",
                                  onClick: () =>
                                    openModal(() => (
                                      <AttachmentDetailModal
                                        attachmentId={attachment.id}
                                      />
                                    )),
                                },
                                {
                                  label: t("remove"),
                                  tone: "danger",
                                  onClick: () =>
                                    dispatch({
                                      type: "removeAttachment",
                                      entityId: current().id,
                                      index: index(),
                                    }),
                                },
                              ]}
                            />
                          )}
                        </For>
                      </Show>
                    </div>
                  </GroupedSection>
                </div>
              </Show>
            </div>
          );
        }}
      </Show>
    </Modal>
  );
}
