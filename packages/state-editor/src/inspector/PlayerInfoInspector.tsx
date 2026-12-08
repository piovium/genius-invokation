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
import type { PlungingStatus } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { getImageUrl } from "../state/assets";
import { getPlungingStatusOptions } from "../state/constants";
import { getPlayer } from "../state/lookup";
import { setPlayerField, setRoundSkillRows } from "../state/mutations";
import type { LoosePlayerState, PlayerIndex } from "../state/types";
import {
  AddRowButton,
  EmptyState,
  FormRow,
  SegmentedControl,
  Switch,
} from "../ui/Controls";
import { EntityRow } from "../ui/EntityRow";
import { GroupedSection, InspectorHeader } from "../ui/Surface";
import { RoundSkillModal } from "./modals/RoundSkillModal";

export function PlayerInfoInspector(props: { who: PlayerIndex }) {
  const { gameState, updateState, openModal, catalog, t } =
    useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);

  const updateField = <K extends keyof LoosePlayerState>(
    field: K,
    value: LoosePlayerState[K],
  ) => {
    const who = props.who;
    updateState((draft) => setPlayerField(draft, who, field, value));
  };

  const plungingOptions = createMemo(() => getPlungingStatusOptions(t));

  const roundSkillRows = createMemo(() =>
    Array.from(player().roundSkillLog.entries()),
  );

  const usedCharacterIds = createMemo(() =>
    roundSkillRows().map(([charId]) => charId),
  );

  const commitRows = (rows: readonly (readonly [number, number[]])[]) => {
    const who = props.who;
    updateState((draft) => setRoundSkillRows(draft, who, rows));
  };

  const openAddSkillModal = () => {
    const who = props.who;
    openModal(() => (
      <RoundSkillModal
        who={who}
        disabledCharacterIds={usedCharacterIds()}
        onSubmit={(characterId, skillIds) => {
          commitRows([...roundSkillRows(), [characterId, skillIds]]);
        }}
      />
    ));
  };

  const openEditSkillModal = (rowIndex: number) => {
    const row = roundSkillRows()[rowIndex];
    if (!row) {
      return;
    }
    const who = props.who;
    const [editingCharacterId, editingSkillIds] = row;
    const disabledCharacterIds = usedCharacterIds().filter(
      (id) => id !== editingCharacterId,
    );
    openModal(() => (
      <RoundSkillModal
        who={who}
        editingCharacterId={editingCharacterId}
        editingSkillIds={editingSkillIds}
        disabledCharacterIds={disabledCharacterIds}
        onSubmit={(characterId, skillIds) => {
          const next = [...roundSkillRows()];
          next[rowIndex] = [characterId, skillIds];
          commitRows(next);
        }}
      />
    ));
  };

  return (
    <div class="space-y-5">
      <InspectorHeader title={t("playerInfoTitle", { who: props.who })} />

      <GroupedSection title={t("playerFlags")}>
        <FormRow label={t("declaredEndFlag")}>
          <Switch
            ariaLabel={t("declaredEndFlag")}
            checked={player().declaredEnd}
            onChange={(value) => updateField("declaredEnd", value)}
          />
        </FormRow>
        <FormRow label={t("hasDefeatedFlag")}>
          <Switch
            ariaLabel={t("hasDefeatedFlag")}
            checked={player().hasDefeated}
            onChange={(value) => updateField("hasDefeated", value)}
          />
        </FormRow>
        <FormRow label={t("canChargedFlag")}>
          <Switch
            ariaLabel={t("canChargedFlag")}
            checked={player().canCharged}
            onChange={(value) => updateField("canCharged", value)}
          />
        </FormRow>
        <FormRow label={t("legendUsedFlag")}>
          <Switch
            ariaLabel={t("legendUsedFlag")}
            checked={player().legendUsed}
            onChange={(value) => updateField("legendUsed", value)}
          />
        </FormRow>
        <FormRow label={t("skipNextTurnFlag")}>
          <Switch
            ariaLabel={t("skipNextTurnFlag")}
            checked={player().skipNextTurn}
            onChange={(value) => updateField("skipNextTurn", value)}
          />
        </FormRow>
        <FormRow label={t("plungingStatus")}>
          <SegmentedControl
            size="sm"
            value={player().plungingStatus}
            options={plungingOptions()}
            onChange={(value) =>
              updateField("plungingStatus", value as PlungingStatus)
            }
          />
        </FormRow>
      </GroupedSection>

      <GroupedSection title={t("roundSkillLogTitle")}>
        <Show
          when={roundSkillRows().length > 0}
          fallback={<EmptyState title={t("noRoundSkillLog")} />}
        >
          <div>
            <For each={roundSkillRows()}>
              {([characterId, skillIds], index) => {
                const character = createMemo(() =>
                  catalog().characters.find((item) => item.id === characterId),
                );
                const iconSrc = createMemo(() => {
                  const item = character();
                  return item ? getImageUrl(item, "icon") : undefined;
                });
                const skillNames = createMemo(() =>
                  skillIds
                    .map((id) =>
                      catalog().allInitiativeSkills.find(
                        (skill) => skill.id === id,
                      ),
                    )
                    .filter((skill) => skill !== undefined)
                    .map((skill) => skill.name),
                );

                return (
                  <EntityRow
                    variant="row"
                    imageSrc={iconSrc()}
                    imageMode="icon"
                    title={
                      character()?.name ??
                      t("characterFallback", { id: characterId })
                    }
                    tags={skillNames()}
                    actions={[
                      {
                        label: t("edit"),
                        tone: "accent",
                        onClick: () => openEditSkillModal(index()),
                      },
                      {
                        label: t("delete"),
                        tone: "danger",
                        onClick: () =>
                          commitRows(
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
    </div>
  );
}
