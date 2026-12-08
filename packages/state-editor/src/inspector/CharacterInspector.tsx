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
  getEntityItemDescription,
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
import { ConfirmModal } from "../ui/Modal";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { VariableGrid } from "./VariableGrid";
import { CharacterPickerModal } from "./modals/CharacterPickerModal";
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

  const openCharacterPicker = () => {
    const existingIds = new Set(
      player()
        .characters.map((item) => item?.definition.id)
        .filter((id): id is number => typeof id === "number"),
    );
    const currentDefId = character()?.definition.id;
    const who = props.who;
    const characterIndex = props.characterIndex;
    openModal(() => (
      <CharacterPickerModal
        excludedDefinitionIds={existingIds}
        currentDefinitionId={currentDefId}
        onSelect={(definition) => {
          dispatch({
            type: "replaceCharacter",
            who,
            characterIndex,
            definition,
          });
        }}
      />
    ));
  };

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
    <Show
      when={character()}
      fallback={
        <div class="space-y-4">
          <InspectorHeader
            title={t("characterUnselectedTitle", {
              index: props.characterIndex + 1,
            })}
          />
          <AddRowButton
            label={t("selectCharacter")}
            onClick={openCharacterPicker}
          />
        </div>
      }
    >
      {(resolved) => {
        const current = () => resolved();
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
              subtitle={t("characterSubtitle", {
                defId: current().definition.id,
                id: current().id,
              })}
              actions={
                <Button size="sm" onClick={openCharacterPicker}>
                  {t("changeCharacter")}
                </Button>
              }
            />

            <div class="pt-3 border-t border-[var(--gi-editor-separator)] flex items-center gap-3">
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
                      <Badge tone="accent">{t("activeCharacter")}</Badge>
                    </Show>
                    <Show when={defeated()}>
                      <Badge tone="danger">{t("defeatedFull")}</Badge>
                    </Show>
                  </div>
                </Show>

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
    <GroupedSection
      title={t("characterEntitiesTitle")}
      description={t("characterEntitiesDesc")}
    >
      <Show
        when={props.character.entities.length > 0}
        fallback={<EmptyState title={t("noCharacterEntities")} />}
      >
        <div>
          <For each={props.character.entities}>
            {(entity, index) => {
              const mode = () =>
                entity.definition.type === "status" ? "icon" : "card";
              return (
                <EntityRow
                  variant="row"
                  imageSrc={getImageUrl(entity.definition, mode())}
                  imageMode={mode()}
                  title={getDefinitionName(entity.definition, locale())}
                  subtitle={getEntityItemDescription(entity, t)}
                  definition={entity.definition}
                  tags={getEntityVisibleVarBadges(entity)}
                  actions={[
                    {
                      label: t("moveUp"),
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
