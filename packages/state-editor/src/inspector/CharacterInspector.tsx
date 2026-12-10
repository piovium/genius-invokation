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
import type { EntityDefinition, EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { formatCharacterEnergyLabels } from "../i18n";
import { getImageUrl } from "../state/assets";
import {
  getDefinitionName,
  getEntityVisibleVarBadges,
} from "../state/catalog";
import {
  AURA_OPTIONS,
  CHARACTER_ENTITY_FILTER_TAGS,
  getAuraIconIds,
  getAuraLabel,
  getEquipmentCategoryLabel,
} from "../state/constants";
import {
  getCharacterEnergy,
  getExtraCharacterVariables,
  getPlayer,
  isCharacterDefeated,
} from "../state/lookup";
import {
  computeReorderDelta,
  findDuplicateDefinitionIndex,
  findExistingCategoryConflict,
  getEquipmentInvalidity,
} from "../state/rules";
import type { EditorSection, PlayerIndex } from "../state/types";
import {
  AddRowButton,
  Badge,
  Button,
  EmptyState,
  FormRow,
  NumberStepper,
} from "../ui/Controls";
import { EntityRow } from "../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon } from "../ui/Icons";
import { ConfirmModal } from "../ui/Modal";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { VariableGrid } from "./VariableGrid";
import { openCharacterPickerModal } from "./actions";
import { EntityDetailModal } from "./modals/EntityDetailModal";
import { EntityPickerModal } from "./modals/EntityPickerModal";

export function CharacterInspector(props: {
  who: PlayerIndex;
  characterIndex: number;
  onSelectSection: (section: EditorSection) => void;
}) {
  const { gameState, dispatch, openModal, locale, t } =
    useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const character = () => player().characters[props.characterIndex] ?? null;

  const openCharacterPicker = () =>
    openCharacterPickerModal(
      { gameState, dispatch, openModal },
      props.who,
      props.characterIndex,
    );

  const handleMove = (delta: number) => {
    const who = props.who;
    const characterIndex = props.characterIndex;
    const nextIndex = characterIndex + delta;
    if (nextIndex < 0 || nextIndex >= 3) {
      return;
    }
    dispatch({
      type: "moveCharacter",
      who,
      index: characterIndex,
      delta,
    });
    props.onSelectSection({
      kind: "character",
      who,
      characterIndex: nextIndex,
    });
  };

  return (
    <div class="space-y-4">
      <div
        role="tablist"
        aria-label={t("charSlotSwitcherAria", { who: props.who })}
        class="grid grid-cols-3 gap-1.5"
      >
        <For each={[0, 1, 2]}>
          {(slotIndex) => {
            const slotChar = () => player().characters[slotIndex] ?? null;
            const slotName = () => {
              const ch = slotChar();
              return ch
                ? getDefinitionName(ch.definition, locale())
                : t("unselected");
            };
            const isSelectedSlot = () => props.characterIndex === slotIndex;
            const isActiveSlot = () => {
              const ch = slotChar();
              return Boolean(ch && player().activeCharacterId === ch.id);
            };
            const isDefeatedSlot = () => {
              const ch = slotChar();
              return Boolean(ch && isCharacterDefeated(ch));
            };
            return (
              <button
                type="button"
                role="tab"
                aria-selected={isSelectedSlot() ? "true" : "false"}
                title={slotName()}
                onClick={() =>
                  props.onSelectSection({
                    kind: "character",
                    who: props.who,
                    characterIndex: slotIndex,
                  })
                }
                class={[
                  "flex items-center justify-center gap-1.5 rounded-[8px] border px-2 py-1.5 text-[12px] font-medium transition cursor-pointer min-w-0",
                  isSelectedSlot()
                    ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                    : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)] hover:border-[var(--gi-editor-border-strong)]",
                ]}
              >
                <span class="shrink-0 gi-tabular">{slotIndex + 1}</span>
                <span class="truncate text-[11px]">{slotName()}</span>
                <Show when={isDefeatedSlot()}>
                  <span class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-danger)] shrink-0" />
                </Show>
                <Show when={!isDefeatedSlot() && isActiveSlot()}>
                  <span class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-success)] shrink-0" />
                </Show>
              </button>
            );
          }}
        </For>
      </div>

      <Show
        when={character()?.id}
        keyed
        fallback={
          <div class="space-y-4">
            <InspectorHeader
              title={t("characterUnselectedTitle", {
                index: props.characterIndex + 1,
              })}
              subtitle={t("characterSideSubtitle", {
                who: props.who,
                side: t(props.who === 0 ? "selfSide" : "opponentSide"),
              })}
            />
            <AddRowButton
              label={t("selectCharacter")}
              onClick={openCharacterPicker}
            />
          </div>
        }
      >
      {(resolvedId) => (
        <Show when={character()}>
          {(resolved) => {
            const current = () => resolved();
            void resolvedId;
        const defeated = () => isCharacterDefeated(current());
        const isActive = () => player().activeCharacterId === current().id;
        const energyInfo = createMemo(() => {
          const info = getCharacterEnergy(current());
          return {
            ...info,
            ...formatCharacterEnergyLabels(info, t),
          };
        });
        const extraVariables = createMemo(() =>
          getExtraCharacterVariables(current()),
        );
        const characterName = () =>
          getDefinitionName(current().definition, locale());

        const openDefeatConfirm = () => {
          const targetId = current().id;
          const name = characterName();
          openModal(() => (
            <ConfirmModal
              title={t("defeatConfirmTitle")}
              message={t("defeatConfirmMessage", { name })}
              confirmText={t("defeatConfirmButton")}
              onConfirm={() => {
                dispatch({ type: "defeatCharacter", characterId: targetId });
              }}
            />
          ));
        };

        return (
          <div class="space-y-5">
            <InspectorHeader
              title={t("characterTitle", {
                index: props.characterIndex + 1,
                name: characterName(),
              })}
              subtitle={t("characterSideSubtitle", {
                who: props.who,
                side: t(props.who === 0 ? "selfSide" : "opponentSide"),
              })}
              actions={
                <Button size="sm" onClick={openCharacterPicker}>
                  {t("changeCharacter")}
                </Button>
              }
            />

            <div class="flex items-center gap-3 rounded-[10px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] p-3">
              <div class="w-[clamp(52px,10cqi,84px)] aspect-[7/12] shrink-0 rounded-[8px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)]">
                <img
                  src={getImageUrl(current().definition, "card")}
                  alt={characterName()}
                  class={[
                    "w-full h-full object-cover object-center block",
                    defeated() ? "grayscale opacity-55" : "",
                  ]}
                />
              </div>

              <div class="flex-1 min-w-0 space-y-2">
                <Show when={isActive() || defeated()}>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Show when={isActive()}>
                      <Badge tone="success">{t("activeCharacter")}</Badge>
                    </Show>
                    <Show when={defeated()}>
                      <Badge tone="danger">{t("defeatedFull")}</Badge>
                    </Show>
                  </div>
                </Show>

                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      disabled={props.characterIndex === 0}
                      onClick={() => handleMove(-1)}
                    >
                      {t("moveLeft")}
                    </Button>
                    <Button
                      size="sm"
                      disabled={props.characterIndex >= 2}
                      onClick={() => handleMove(1)}
                    >
                      {t("moveRight")}
                    </Button>
                    <Button
                      size="sm"
                      variant="accentSoft"
                      disabled={isActive() || defeated()}
                      onClick={() =>
                        dispatch({
                          type: "setActiveCharacter",
                          who: props.who,
                          characterId: current().id,
                        })
                      }
                    >
                      {t("setActive")}
                    </Button>
                  </div>
                  <Show
                    when={defeated()}
                    fallback={
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={openDefeatConfirm}
                      >
                        {t("markDefeated")}
                      </Button>
                    }
                  >
                    <Button
                      size="sm"
                      variant="accentSoft"
                      onClick={() =>
                        dispatch({
                          type: "reviveCharacter",
                          characterId: current().id,
                        })
                      }
                    >
                      {t("reviveCharacter")}
                    </Button>
                  </Show>
                </div>
              </div>
            </div>

            <GroupedSection title={t("baseAttributes")}>
              <FormRow label={t("health")}>
                <div class="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="subtle"
                    disabled={
                      defeated() ||
                      current().variables.health ===
                        current().variables.maxHealth
                    }
                    onClick={() =>
                      dispatch({
                        type: "setStateVariable",
                        targetId: current().id,
                        key: "health",
                        value: current().variables.maxHealth,
                      })
                    }
                  >
                    {t("fullHealth")}
                  </Button>
                  <NumberStepper
                    ariaLabel={t("health")}
                    value={current().variables.health}
                    min={0}
                    disabled={defeated()}
                    onChange={(value) =>
                      dispatch({
                        type: "setStateVariable",
                        targetId: current().id,
                        key: "health",
                        value,
                      })
                    }
                  />
                </div>
              </FormRow>
              <FormRow label={t("maxHealth")}>
                <NumberStepper
                  ariaLabel={t("maxHealth")}
                  value={current().variables.maxHealth}
                  min={1}
                  disabled={defeated()}
                  onChange={(value) =>
                    dispatch({
                      type: "setStateVariable",
                      targetId: current().id,
                      key: "maxHealth",
                      value,
                    })
                  }
                />
              </FormRow>
              <FormRow
                label={energyInfo().label}
                hint={
                  energyInfo().isSpecial
                    ? t("maxHint", { max: energyInfo().max })
                    : t("currentMaxHint", {
                        max: current().variables.maxEnergy,
                      })
                }
              >
                <div class="flex flex-wrap items-center justify-end gap-2">
                  <Show
                    when={energyInfo().max >= 1 && energyInfo().max <= 5}
                    fallback={
                      <Show when={energyInfo().max > 5}>
                        <Button
                          size="sm"
                          variant="subtle"
                          disabled={
                            defeated() ||
                            energyInfo().current >= energyInfo().max
                          }
                          onClick={() =>
                            dispatch({
                              type: "setCharacterEnergy",
                              characterId: current().id,
                              value: energyInfo().max,
                            })
                          }
                        >
                          {t("fullEnergy")}
                        </Button>
                      </Show>
                    }
                  >
                    <div
                      class="flex items-center gap-1"
                      role="group"
                      aria-label={energyInfo().label}
                    >
                      <For
                        each={Array.from(
                          { length: energyInfo().max },
                          (_, idx) => idx + 1,
                        )}
                      >
                        {(level) => {
                          const filled = () => energyInfo().current >= level;
                          const nextValue = () =>
                            energyInfo().current === level ? level - 1 : level;
                          return (
                            <button
                              type="button"
                              disabled={defeated()}
                              aria-label={t("energyPipAria", {
                                value: nextValue(),
                                label: energyInfo().label,
                              })}
                              title={t("energyPipAria", {
                                value: nextValue(),
                                label: energyInfo().label,
                              })}
                              onClick={() =>
                                dispatch({
                                  type: "setCharacterEnergy",
                                  characterId: current().id,
                                  value: nextValue(),
                                })
                              }
                              class={[
                                "w-4 h-4 rounded-full border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                filled()
                                  ? energyInfo().isSpecial
                                    ? "border-[var(--gi-editor-special-text)] bg-[var(--gi-editor-special-text)]"
                                    : "border-[var(--gi-editor-energy-text)] bg-[var(--gi-editor-energy-text)]"
                                  : "border-[var(--gi-editor-border-strong)] bg-transparent hover:border-[var(--gi-editor-text-secondary)]",
                              ]}
                            />
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                  <NumberStepper
                    ariaLabel={energyInfo().label}
                    value={energyInfo().current}
                    min={0}
                    disabled={defeated()}
                    onChange={(value) =>
                      dispatch({
                        type: "setCharacterEnergy",
                        characterId: current().id,
                        value,
                      })
                    }
                  />
                </div>
              </FormRow>
              <FormRow label={t("elementAura")} stacked>
                <div class="flex flex-wrap gap-1.5">
                  <For each={AURA_OPTIONS}>
                    {(aura) => {
                      const selected = () => current().variables.aura === aura;
                      const icons = () => getAuraIconIds(aura);
                      return (
                        <button
                          type="button"
                          disabled={defeated()}
                          onClick={() =>
                            dispatch({
                              type: "setCharacterAura",
                              characterId: current().id,
                              aura,
                            })
                          }
                          class={[
                            "inline-flex items-center gap-1 rounded-[8px] border px-2 py-1 text-[12px] font-medium transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                            selected()
                              ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                              : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                          ]}
                        >
                          <For each={icons()}>
                            {(id) => (
                              <img
                                src={getImageUrl({ id }, "icon")}
                                alt=""
                                class="w-3.5 h-3.5 rounded-full object-cover block"
                              />
                            )}
                          </For>
                          <span>{getAuraLabel(aura, t)}</span>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </FormRow>
            </GroupedSection>

            <Show when={extraVariables().length > 0}>
              <DisclosureSection
                title={t("extraVariables")}
                summary={t("countItems", { count: extraVariables().length })}
              >
                <VariableGrid
                  entries={extraVariables()}
                  disabled={defeated()}
                  onChange={(key, value) =>
                    dispatch({
                      type: "setStateVariable",
                      targetId: current().id,
                      key,
                      value,
                    })
                  }
                />
              </DisclosureSection>
            </Show>

            <CharacterEntitiesSection
              who={props.who}
              character={current()}
              defeated={defeated()}
            />
          </div>
          );
          }}
        </Show>
      )}
      </Show>
    </div>
  );
}

function CharacterEntitiesSection(props: {
  who: PlayerIndex;
  character: {
    readonly id: number;
    readonly entities: readonly EntityState[];
    readonly definition: {
      readonly id: number;
      readonly tags: readonly string[];
    };
  };
  defeated: boolean;
}) {
  const { dispatch, openModal, locale, t } = useStateEditorContext();

  const handleSelectDefinition = (
    definition: EntityDefinition,
    closePicker: () => void,
  ) => {
    const chId = props.character.id;
    const currentLocale = locale();
    const invalidity = getEquipmentInvalidity(
      definition,
      props.character.definition,
    );
    if (invalidity) {
      const entityName = getDefinitionName(definition, currentLocale);
      const message =
        invalidity === "weapon"
          ? t("invalidWeaponMessage", { name: entityName })
          : t("invalidTalentMessage", { name: entityName });
      openModal(() => (
        <ConfirmModal
          title={t("invalidEntityTitle")}
          message={message}
          confirmText={t("gotIt")}
          tone="primary"
          showCancel={false}
        />
      ));
      return;
    }

    const duplicateIndex = findDuplicateDefinitionIndex(
      props.character.entities,
      definition.id,
    );
    if (duplicateIndex !== -1) {
      openModal(() => (
        <ConfirmModal
          title={t("duplicateEntityTitle")}
          message={t("duplicateCharacterEntityMessage", {
            name: getDefinitionName(definition, currentLocale),
          })}
          confirmText={t("confirmOverride")}
          onConfirm={() => {
            dispatch({
              type: "replaceEntity",
              target: { kind: "characterEntities", characterId: chId },
              index: duplicateIndex,
              definition,
            });
            closePicker();
          }}
        />
      ));
      return;
    }

    const conflict = findExistingCategoryConflict(
      props.character.entities,
      definition,
    );
    if (conflict) {
      const existingEntity = props.character.entities[conflict.index];
      const categoryLabel = getEquipmentCategoryLabel(conflict.category, t);
      openModal(() => (
        <ConfirmModal
          title={t("existingCategoryTitle", { category: categoryLabel })}
          message={t("replaceCategoryMessage", {
            category: categoryLabel,
            existing: existingEntity
              ? getDefinitionName(existingEntity.definition, currentLocale)
              : "",
            incoming: getDefinitionName(definition, currentLocale),
          })}
          confirmText={t("confirmReplace")}
          onConfirm={() => {
            dispatch({
              type: "replaceEntity",
              target: { kind: "characterEntities", characterId: chId },
              index: conflict.index,
              definition,
            });
            closePicker();
          }}
        />
      ));
      return;
    }

    dispatch({
      type: "addEntity",
      target: { kind: "characterEntities", characterId: chId },
      definition,
    });
    closePicker();
  };

  const openAddEntityModal = () => {
    openModal(() => {
      let dialogRef!: HTMLDialogElement;
      return (
        <EntityPickerModal
          ref={(el) => {
            dialogRef = el;
          }}
          type="characterEntities"
          showTypeFilter
          showTagFilter
          availableTags={CHARACTER_ENTITY_FILTER_TAGS}
          maxResults={60}
          onSelect={(definition) =>
            handleSelectDefinition(definition, () => dialogRef.close())
          }
        />
      );
    });
  };

  return (
    <GroupedSection title={t("characterEntitiesTitle")}>
      <Show
        when={props.character.entities.length > 0}
        fallback={<EmptyState title={t("noCharacterEntities")} />}
      >
        <div>
          <For each={props.character.entities}>
            {(entity, index) => {
              const mode = () =>
                entity.definition.type === "status" ? "icon" : "card";
              const target = () =>
                ({
                  kind: "characterEntities",
                  characterId: props.character.id,
                }) as const;
              return (
                <EntityRow
                  imageSrc={getImageUrl(entity.definition, mode())}
                  imageMode={mode()}
                  title={getDefinitionName(entity.definition, locale())}
                  definition={entity.definition}
                  tags={getEntityVisibleVarBadges(entity)}
                  onInspect={() => {
                    const who = props.who;
                    openModal(() => (
                      <EntityDetailModal
                        who={who}
                        area="characterEntities"
                        entityId={entity.id}
                      />
                    ));
                  }}
                  dragItem={{
                    kind: "entity",
                    target: target(),
                    index: index(),
                    entityId: entity.id,
                  }}
                  canAcceptReorder={(item) =>
                    item.kind === "entity" &&
                    item.target.kind === "characterEntities" &&
                    item.target.characterId === props.character.id &&
                    item.index !== index()
                  }
                  onReorderDrop={(item, position) => {
                    if (item.kind !== "entity") {
                      return;
                    }
                    const delta = computeReorderDelta(
                      item.index,
                      index(),
                      position,
                    );
                    if (delta !== 0) {
                      dispatch({
                        type: "moveEntity",
                        target: target(),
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
                          type: "moveEntity",
                          target: {
                            kind: "characterEntities",
                            characterId: props.character.id,
                          },
                          index: index(),
                          delta: -1,
                        }),
                    },
                    {
                      label: t("moveDown"),
                      icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
                      title: t("moveDownTitle"),
                      disabled: index() >= props.character.entities.length - 1,
                      onClick: () =>
                        dispatch({
                          type: "moveEntity",
                          target: {
                            kind: "characterEntities",
                            characterId: props.character.id,
                          },
                          index: index(),
                          delta: 1,
                        }),
                    },
                    {
                      label: t("detail"),
                      tone: "accent",
                      onClick: () => {
                        const who = props.who;
                        openModal(() => (
                          <EntityDetailModal
                            who={who}
                            area="characterEntities"
                            entityId={entity.id}
                          />
                        ));
                      },
                    },
                    {
                      label: t("remove"),
                      tone: "danger",
                      onClick: () =>
                        dispatch({
                          type: "removeEntity",
                          target: {
                            kind: "characterEntities",
                            characterId: props.character.id,
                          },
                          index: index(),
                        }),
                    },
                  ]}
                />
              );
            }}
          </For>
        </div>
      </Show>

      <AddRowButton
        variant="row"
        label={t("appendEntity")}
        disabled={props.defeated}
        onClick={openAddEntityModal}
      />
    </GroupedSection>
  );
}
