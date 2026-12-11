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
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { getPlungingStatusOptions } from "../state/constants";
import { updateRoundSkillLog } from "../state/mutations";
import type { PlayerBooleanFlag, PlayerIndex } from "../state/types";
import {
  AddRowButton,
  Button,
  EmptyState,
  FormRow,
  SegmentedControl,
  Switch,
} from "../ui/Controls";
import { EntityRow } from "../ui/EntityRow";
import { TrashIcon } from "../ui/Icons";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { RoundSkillModal } from "./modals/RoundSkillModal";

export function PlayerInfoInspector(props: { who: PlayerIndex }) {
  const { gameState, updateState, openModal, selectSection, catalog, locale, t } =
    useStateEditorContext();
  const player = () => gameState().players[props.who];

  const updateBoolFlag = (flag: PlayerBooleanFlag, value: boolean) => {
    const who = props.who;
    updateState((draft) => {
      draft.players[who][flag] = value;
    });
  };

  const plungingOptions = createMemo(() => getPlungingStatusOptions(t));

  const roundSkillRows = createMemo(() =>
    Array.from(player().roundSkillLog.entries()),
  );

  const commitRows = (
    who: PlayerIndex,
    rows: readonly (readonly [number, number[]])[],
  ) => {
    updateState((draft) => {
      draft.players[who].roundSkillLog = new Map(
        rows.map(([charId, skillIds]) => [charId, [...skillIds]]),
      );
    });
  };

  const openAddSkillModal = () => {
    const who = props.who;
    openModal(() => (
      <RoundSkillModal
        who={who}
        disabledCharacterIds={Array.from(
          gameState().players[who].roundSkillLog.keys(),
        )}
        onSubmit={(characterId, skillIds) => {
          updateState((draft) => {
            updateRoundSkillLog(draft.players[who], (next) => {
              next.set(characterId, [...skillIds]);
            });
          });
        }}
      />
    ));
  };

  const openEditSkillModal = (editingCharacterId: number) => {
    const who = props.who;
    const editingSkillIds = player().roundSkillLog.get(editingCharacterId);
    if (!editingSkillIds) {
      return;
    }
    openModal(() => (
      <RoundSkillModal
        who={who}
        editingCharacterId={editingCharacterId}
        editingSkillIds={[...editingSkillIds]}
        disabledCharacterIds={Array.from(
          gameState().players[who].roundSkillLog.keys(),
        ).filter((id) => id !== editingCharacterId)}
        onSubmit={(characterId, skillIds) => {
          updateState((draft) => {
            const entries = Array.from(
              draft.players[who].roundSkillLog.entries(),
            );
            const replaced = entries.some(([id]) => id === editingCharacterId)
              ? entries.flatMap(([id, existingSkills]): [number, number[]][] => {
                  if (id === editingCharacterId) {
                    return [[characterId, [...skillIds]]];
                  }
                  if (id === characterId) {
                    return [];
                  }
                  return [[id, [...existingSkills]]];
                })
              : [...entries, [characterId, [...skillIds]] as [number, number[]]];
            draft.players[who].roundSkillLog = new Map(replaced);
          });
        }}
      />
    ));
  };

  const diagnosticCount = () =>
    player().removedEntities.length +
    player().phaseDamageLog.length +
    player().phaseReactionLog.length;

  return (
    <div class="space-y-5">
      <InspectorHeader
        title={t("playerInfoTitle", { who: props.who })}
        actions={
          <Button
            size="sm"
            onClick={() =>
              selectSection({ kind: "deckImport", who: props.who })
            }
          >
            {t("deckImportButton")}
          </Button>
        }
      />

      <GroupedSection title={t("playerFlags")}>
        <FormRow label={t("declaredEndFlag")}>
          <Switch
            ariaLabel={t("declaredEndFlag")}
            checked={player().declaredEnd}
            onChange={(value) => updateBoolFlag("declaredEnd", value)}
          />
        </FormRow>
        <FormRow label={t("hasDefeatedFlag")}>
          <Switch
            ariaLabel={t("hasDefeatedFlag")}
            checked={player().hasDefeated}
            onChange={(value) => updateBoolFlag("hasDefeated", value)}
          />
        </FormRow>
        <FormRow label={t("canChargedFlag")}>
          <Switch
            ariaLabel={t("canChargedFlag")}
            checked={player().canCharged}
            onChange={(value) => updateBoolFlag("canCharged", value)}
          />
        </FormRow>
        <FormRow label={t("legendUsedFlag")}>
          <Switch
            ariaLabel={t("legendUsedFlag")}
            checked={player().legendUsed}
            onChange={(value) => updateBoolFlag("legendUsed", value)}
          />
        </FormRow>
        <FormRow label={t("skipNextTurnFlag")}>
          <Switch
            ariaLabel={t("skipNextTurnFlag")}
            checked={player().skipNextTurn}
            onChange={(value) => updateBoolFlag("skipNextTurn", value)}
          />
        </FormRow>
        <FormRow label={t("defeatedSwitching")}>
          <Switch
            ariaLabel={t("defeatedSwitching")}
            checked={player().defeatedSwitching}
            onChange={(value) => updateBoolFlag("defeatedSwitching", value)}
          />
        </FormRow>
        <FormRow label={t("plungingStatus")}>
          <SegmentedControl
            size="sm"
            value={player().plungingStatus}
            options={plungingOptions()}
            onChange={(value) => {
              const who = props.who;
              updateState((draft) => {
                draft.players[who].plungingStatus = value;
              });
            }}
          />
        </FormRow>
      </GroupedSection>

      <GroupedSection title={t("roundSkillLogTitle")}>
        <Show
          when={roundSkillRows().length > 0}
          fallback={<EmptyState title={t("noRoundSkillLog")} />}
        >
          <div>
            <For each={roundSkillRows()} keyed={([charId]) => charId}>
              {(row, index) => {
                const characterId = () => row()[0];
                const character = createMemo(() =>
                  catalog().characters.find((item) => item.id === characterId()),
                );
                const iconSrc = createMemo(() => {
                  const item = character();
                  return item ? getImageUrl(item, "icon") : undefined;
                });
                const skillNames = createMemo(() => {
                  const counts = new Map<number, number>();
                  row()[1].forEach((id) => {
                    counts.set(id, (counts.get(id) ?? 0) + 1);
                  });
                  return Array.from(counts.entries()).map(([id, count]) => {
                    const name =
                      catalog().allInitiativeSkills.find(
                        (skill) => skill.id === id,
                      )?.name ?? `#${id}`;
                    return count > 1 ? `${name} ×${count}` : name;
                  });
                });

                return (
                  <EntityRow
                    imageSrc={iconSrc()}
                    imageMode="icon"
                    title={
                      character()?.name ??
                      t("characterFallback", { id: characterId() })
                    }
                    tags={skillNames()}
                    onInspect={() => openEditSkillModal(characterId())}
                    actions={[
                      {
                        label: t("delete"),
                        icon: <TrashIcon class="w-3.5 h-3.5" />,
                        tone: "danger",
                        onClick: () =>
                          commitRows(
                            props.who,
                            roundSkillRows().filter((_, i) => i !== index()),
                          ),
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
          label={t("addSkillLog")}
          onClick={openAddSkillModal}
        />
      </GroupedSection>

      <DisclosureSection
        title={`${t("removedEntities")} & ${t("phaseLogs")}`}
        summary={t("countItems", { count: diagnosticCount() })}
      >
        <FormRow
          label={t("removedEntities")}
          hint={
            player().removedEntities.length > 0
              ? player()
                  .removedEntities.slice(0, 6)
                  .map(
                    (item) =>
                      `${getDefinitionName(item.definition, locale())}(#${item.id})`,
                  )
                  .join(", ")
              : undefined
          }
        >
          <div class="flex items-center gap-2">
            <span class="text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
              {player().removedEntities.length}
            </span>
            <Button
              size="sm"
              variant="danger"
              disabled={player().removedEntities.length === 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  draft.players[who].removedEntities = [];
                });
              }}
            >
              {t("clear")}
            </Button>
          </div>
        </FormRow>
        <FormRow label={t("phaseDamageLogLabel")}>
          <div class="flex items-center gap-2">
            <span class="text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
              {player().phaseDamageLog.length}
            </span>
            <Button
              size="sm"
              variant="danger"
              disabled={player().phaseDamageLog.length === 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  draft.players[who].phaseDamageLog = [];
                });
              }}
            >
              {t("clear")}
            </Button>
          </div>
        </FormRow>
        <FormRow label={t("phaseReactionLogLabel")}>
          <div class="flex items-center gap-2">
            <span class="text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
              {player().phaseReactionLog.length}
            </span>
            <Button
              size="sm"
              variant="danger"
              disabled={player().phaseReactionLog.length === 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  draft.players[who].phaseReactionLog = [];
                });
              }}
            >
              {t("clear")}
            </Button>
          </div>
        </FormRow>
      </DisclosureSection>
    </div>
  );
}
