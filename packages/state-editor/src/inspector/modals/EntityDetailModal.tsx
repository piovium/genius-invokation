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
import { removeAttachment, reorderAttachment } from "../../state/mutations";
import { computeReorderDelta } from "../../state/rules";
import { isRecord } from "../../state/schema";
import type { EditorEntityArea } from "../../state/types";
import { Badge, Button, EmptyState, SearchInput } from "../../ui/Controls";
import { EntityRow } from "../../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon, TrashIcon } from "../../ui/Icons";
import { Modal } from "../../ui/Modal";
import { RawJsonEditor } from "../../ui/RawJsonEditor";
import { GroupedSection } from "../../ui/Surface";
import { VariableGrid } from "../VariableGrid";
import { addAttachmentWithConfirm } from "../actions";
import { AttachmentDetailModal } from "./AttachmentDetailModal";

export function EntityDetailModal(props: {
  area: EditorEntityArea;
  entityId: number;
}) {
  const { gameState, updateState, openModal, catalog, locale, t } =
    useStateEditorContext();
  const [query, setQuery] = createSignal("");
  const [rawMode, setRawMode] = createSignal(false);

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
    addAttachmentWithConfirm(
      { gameState, updateState, openModal, locale, t },
      current.id,
      definition,
    );
  };

  const parseRawVariables = (
    parsed: unknown,
  ):
    | { readonly ok: true; readonly value: Record<string, number> }
    | { readonly ok: false; readonly error: string } => {
    if (!isRecord(parsed)) {
      return { ok: false, error: t("rawVarsMustBeObject") };
    }
    const invalidEntry = Object.entries(parsed).find(
      ([, val]) => typeof val !== "number" || !Number.isFinite(val),
    );
    if (invalidEntry) {
      return {
        ok: false,
        error: t("rawVarsMustBeFiniteNumber", { key: invalidEntry[0] }),
      };
    }
    return { ok: true, value: parsed as Record<string, number> };
  };

  const modalTitle = createMemo(() => {
    const current = entity();
    return t("entityDetailTitle", {
      target: current
        ? getDefinitionName(current.definition, locale())
        : `#${props.entityId}`,
    });
  });

  return (
    <Modal size="lg" title={modalTitle()} allowUndo>
      <Show
        when={entity()}
        fallback={<EmptyState title={t("entityNotFound")} />}
      >
        {(current) => {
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
                    {getDefinitionTypeLabel(current().definition, t)} · #
                    {current().id} · Def {current().definition.id}
                  </div>
                  <Show when={getEntityVisibleVarBadges(current()).length > 0}>
                    <div class="flex flex-wrap justify-center gap-1">
                      <For
                        each={getEntityVisibleVarBadges(current())}
                        keyed={(badge) => badge}
                      >
                        {(badge) => <Badge tone="accent">{badge()}</Badge>}
                      </For>
                    </div>
                  </Show>
                </div>

                <div class="flex-1 min-w-0 w-full">
                  <GroupedSection
                    title={t("variableEdit")}
                    surface="subtle"
                    headerRight={
                      <Button
                        size="sm"
                        variant={rawMode() ? "accentSoft" : "subtle"}
                        onClick={() => setRawMode((prev) => !prev)}
                      >
                        {t("rawJson")}
                      </Button>
                    }
                  >
                    <Show
                      when={!rawMode()}
                      fallback={
                        <RawJsonEditor
                          value={current().variables}
                          parse={parseRawVariables}
                          onCommit={(nextVars) => {
                            const targetId = current().id;
                            updateState((draft) => {
                              const target = getEntity(draft, targetId);
                              if (target) {
                                target.variables = nextVars;
                              }
                            });
                          }}
                        />
                      }
                    >
                      <VariableGrid
                        entries={Object.entries(current().variables)}
                        varConfigs={current().definition.varConfigs}
                        onChange={(key, value) => {
                          const targetId = current().id;
                          updateState((draft) => {
                            const target = getEntity(draft, targetId);
                            if (target) {
                              target.variables[key] = value;
                            }
                          });
                        }}
                        onRestoreDefaults={(defaults) => {
                          const targetId = current().id;
                          updateState((draft) => {
                            const target = getEntity(draft, targetId);
                            if (target) {
                              target.variables = {
                                ...target.variables,
                                ...defaults,
                              };
                            }
                          });
                        }}
                      />
                    </Show>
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
                          <For
                            each={filteredAttachments()}
                            keyed={(option) => option.id}
                          >
                            {(option) => (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddAttachment(
                                    current(),
                                    option().definition,
                                  )
                                }
                                class="flex flex-col items-center gap-1 p-2 rounded-[9px] bg-[var(--gi-editor-surface)] border border-[var(--gi-editor-border)] hover:border-[var(--gi-editor-accent)] hover:bg-[var(--gi-editor-accent-soft)] transition text-center cursor-pointer"
                              >
                                <img
                                  src={getImageUrl(option(), "icon")}
                                  alt={option().name}
                                  class="w-10 h-10 rounded-[6px] object-cover object-center block"
                                  loading="lazy"
                                />
                                <div class="text-[11px] font-medium text-[var(--gi-editor-text)] truncate w-full">
                                  {option().name}
                                </div>
                                <div class="text-[10px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                                  #{option().id}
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
                        <For
                          each={current().attachments}
                          keyed={(att) => att.id}
                        >
                          {(attachment, index) => (
                            <EntityRow
                              imageSrc={getImageUrl(
                                attachment().definition,
                                "icon",
                              )}
                              imageMode="icon"
                              title={getDefinitionName(
                                attachment().definition,
                                locale(),
                              )}
                              subtitle={`${t("defType.attachment")} · #${attachment().id} · Def ${attachment().definition.id}`}
                              tags={getEntityVisibleVarBadges(attachment())}
                              onInspect={() => {
                                const attId = attachment().id;
                                openModal(() => (
                                  <AttachmentDetailModal attachmentId={attId} />
                                ));
                              }}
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
                                  const targetId = current().id;
                                  const toIndex = item.index + delta;
                                  updateState((draft) => {
                                    reorderAttachment(
                                      draft,
                                      targetId,
                                      item.index,
                                      toIndex,
                                    );
                                  });
                                }
                              }}
                              actions={[
                                {
                                  label: t("remove"),
                                  icon: <TrashIcon class="w-3.5 h-3.5" />,
                                  tone: "danger",
                                  onClick: () => {
                                    const targetId = current().id;
                                    const attIndex = index();
                                    updateState((draft) => {
                                      removeAttachment(
                                        draft,
                                        targetId,
                                        attIndex,
                                      );
                                    });
                                  },
                                },
                              ]}
                              menuActions={[
                                {
                                  label: t("edit"),
                                  tone: "accent",
                                  onClick: () => {
                                    const attId = attachment().id;
                                    openModal(() => (
                                      <AttachmentDetailModal
                                        attachmentId={attId}
                                      />
                                    ));
                                  },
                                },
                                {
                                  label: t("moveUpTitle"),
                                  icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
                                  disabled: index() === 0,
                                  onClick: () => {
                                    const targetId = current().id;
                                    const fromIndex = index();
                                    updateState((draft) => {
                                      reorderAttachment(
                                        draft,
                                        targetId,
                                        fromIndex,
                                        fromIndex - 1,
                                      );
                                    });
                                  },
                                },
                                {
                                  label: t("moveDownTitle"),
                                  icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
                                  disabled:
                                    index() >=
                                    current().attachments.length - 1,
                                  onClick: () => {
                                    const targetId = current().id;
                                    const fromIndex = index();
                                    updateState((draft) => {
                                      reorderAttachment(
                                        draft,
                                        targetId,
                                        fromIndex,
                                        fromIndex + 1,
                                      );
                                    });
                                  },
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
