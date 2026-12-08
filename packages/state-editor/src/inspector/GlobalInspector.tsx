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
import type { InsufficientDiceBehavior } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import {
  EDITABLE_PHASES,
  getInsufficientDiceOptions,
  getPhaseShortLabel,
} from "../state/constants";
import {
  setCurrentTurn,
  setHostRelatedExecution,
  setHostWho,
  setInsufficientDiceBehavior,
  setPhase,
  setRandomSeed,
  setRoundNumber,
} from "../state/mutations";
import {
  FormRow,
  NumberStepper,
  SegmentedControl,
  SelectField,
  Switch,
} from "../ui/Controls";
import { EntityRow } from "../ui/EntityRow";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { ExtensionModal } from "./modals/ExtensionModal";

export function GlobalInspector(props: { hasInitialValue: boolean }) {
  const { gameState, updateState, openModal, t } = useStateEditorContext();

  const phaseOptions = createMemo(() =>
    EDITABLE_PHASES.map((phase) => ({
      value: phase,
      label: getPhaseShortLabel(phase, t),
    })),
  );

  const playerOptions = createMemo(() => [
    { value: 0 as const, label: t("playerLabel", { who: 0 }) },
    { value: 1 as const, label: t("playerLabel", { who: 1 }) },
  ]);

  const insufficientDiceOptions = createMemo(() =>
    getInsufficientDiceOptions(t),
  );

  return (
    <div class="space-y-5">
      <InspectorHeader title={t("globalInspectorTitle")} />

      <GroupedSection title={t("matchProgress")}>
        <FormRow label={t("currentPhase")}>
          <SegmentedControl
            value={gameState().phase}
            options={phaseOptions()}
            onChange={(phase) =>
              updateState((draft) => setPhase(draft, phase))
            }
          />
        </FormRow>

        <FormRow label={t("currentTurn")}>
          <SegmentedControl
            value={gameState().currentTurn}
            options={playerOptions()}
            onChange={(who) =>
              updateState((draft) => setCurrentTurn(draft, who))
            }
          />
        </FormRow>

        <FormRow label={t("roundNumber")}>
          <NumberStepper
            ariaLabel={t("roundNumber")}
            value={gameState().roundNumber}
            min={1}
            max={gameState().config.maxRoundsCount - 1}
            onChange={(value) =>
              updateState((draft) => setRoundNumber(draft, value))
            }
          />
        </FormRow>

        <FormRow label={t("randomSeed")}>
          <NumberStepper
            ariaLabel={t("randomSeed")}
            widthClass="w-24"
            value={gameState().config.randomSeed}
            onChange={(value) =>
              updateState((draft) => setRandomSeed(draft, value))
            }
          />
        </FormRow>
      </GroupedSection>

      <GroupedSection title={t("settlementConfig")}>
        <FormRow label={t("insufficientDice")}>
          <SelectField
            ariaLabel={t("insufficientDice")}
            value={gameState().config.unexpectedInsufficientDice}
            options={insufficientDiceOptions()}
            onChange={(value) =>
              updateState((draft) =>
                setInsufficientDiceBehavior(
                  draft,
                  value as InsufficientDiceBehavior,
                ),
              )
            }
          />
        </FormRow>

        <FormRow label={t("hostRelatedExecution")}>
          <Switch
            ariaLabel={t("hostRelatedExecution")}
            checked={gameState().config.hostRelatedExecution}
            onChange={(value) =>
              updateState((draft) => setHostRelatedExecution(draft, value))
            }
          />
        </FormRow>

        <Show when={gameState().config.hostRelatedExecution}>
          <FormRow label={t("hostWho")}>
            <SegmentedControl
              value={gameState().config.hostWho}
              options={playerOptions()}
              onChange={(who) =>
                updateState((draft) => setHostWho(draft, who))
              }
            />
          </FormRow>
        </Show>
      </GroupedSection>

      <GroupedSection title={t("extensionsSection")}>
        <div>
          <For each={gameState().extensions}>
            {(extension, index) => (
              <EntityRow
                variant="row"
                title={
                  extension.definition.description ||
                  t("extensionFallback", { id: extension.definition.id })
                }
                subtitle={
                  extension.definition.description
                    ? t("extensionFallback", { id: extension.definition.id })
                    : t("noDescription")
                }
                actions={[
                  {
                    label: t("edit"),
                    tone: "accent",
                    onClick: () =>
                      openModal(() => <ExtensionModal index={index()} />),
                  },
                ]}
              />
            )}
          </For>
        </div>
      </GroupedSection>

      <DisclosureSection
        title={t("metadata")}
        summary={t("nextIdSummary", { id: gameState().iterators.id })}
      >
        <FormRow label={t("dataSource")}>
          <span class="text-[13px] text-[var(--gi-editor-text-secondary)]">
            {props.hasInitialValue
              ? t("dataSourceInitial")
              : t("dataSourceOfficial")}
          </span>
        </FormRow>
        <FormRow label={t("nextStateId")}>
          <span class="text-[13px] text-[var(--gi-editor-text-secondary)] gi-tabular">
            {gameState().iterators.id}
          </span>
        </FormRow>
        <FormRow label={t("randomIterator")}>
          <span class="text-[13px] text-[var(--gi-editor-text-secondary)] gi-tabular">
            {gameState().iterators.random}
          </span>
        </FormRow>
      </DisclosureSection>
    </div>
  );
}
