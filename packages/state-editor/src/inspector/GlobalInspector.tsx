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
import {
  EDITABLE_PHASES,
  getInsufficientDiceOptions,
  getPhaseShortLabel,
  isEditablePhase,
} from "../state/constants";
import {
  Button,
  FormRow,
  NumberStepper,
  SegmentedControl,
  SelectField,
  Switch,
} from "../ui/Controls";
import { EntityRow } from "../ui/EntityRow";
import { CodeIcon, SwapIcon } from "../ui/Icons";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { ExtensionModal } from "./modals/ExtensionModal";

export function GlobalInspector(props: { hasInitialValue: boolean }) {
  const {
    gameState,
    dispatch,
    openModal,
    isDirty,
    notify,
    resetToInitial,
    openSnapshotModal,
    t,
  } = useStateEditorContext();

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
            onChange={(phase) => {
              if (isEditablePhase(phase)) {
                dispatch({ type: "setPhase", phase });
              }
            }}
          />
        </FormRow>

        <FormRow label={t("currentTurn")}>
          <SegmentedControl
            value={gameState().currentTurn}
            options={playerOptions()}
            onChange={(who) => dispatch({ type: "setCurrentTurn", who })}
          />
        </FormRow>

        <FormRow label={t("roundNumber")}>
          <NumberStepper
            ariaLabel={t("roundNumber")}
            value={gameState().roundNumber}
            min={1}
            max={gameState().config.maxRoundsCount - 1}
            onChange={(roundNumber) =>
              dispatch({ type: "setRoundNumber", roundNumber })
            }
          />
        </FormRow>

        <FormRow label={t("randomSeed")}>
          <NumberStepper
            ariaLabel={t("randomSeed")}
            widthClass="w-24"
            value={gameState().config.randomSeed}
            onChange={(seed) => dispatch({ type: "setRandomSeed", seed })}
          />
        </FormRow>
      </GroupedSection>

      <GroupedSection title={t("settlementConfig")}>
        <FormRow label={t("insufficientDice")}>
          <SelectField
            ariaLabel={t("insufficientDice")}
            value={gameState().config.unexpectedInsufficientDice}
            options={insufficientDiceOptions()}
            onChange={(behavior) =>
              dispatch({
                type: "setInsufficientDiceBehavior",
                behavior,
              })
            }
          />
        </FormRow>

        <FormRow label={t("hostRelatedExecution")}>
          <Switch
            ariaLabel={t("hostRelatedExecution")}
            checked={gameState().config.hostRelatedExecution}
            onChange={(enabled) =>
              dispatch({ type: "setHostRelatedExecution", enabled })
            }
          />
        </FormRow>

        <Show when={gameState().config.hostRelatedExecution}>
          <FormRow label={t("hostWho")}>
            <SegmentedControl
              value={gameState().config.hostWho}
              options={playerOptions()}
              onChange={(who) => dispatch({ type: "setHostWho", who })}
            />
          </FormRow>
        </Show>
      </GroupedSection>

      <GroupedSection title={t("scenarioToolsTitle")}>
        <div class="py-2 grid grid-cols-2 gap-2">
          <Button
            size="sm"
            onClick={() => {
              dispatch({ type: "swapPlayers" });
              notify(t("toast.swappedPlayers"), { undoable: true });
            }}
          >
            <SwapIcon class="w-3.5 h-3.5" />
            <span>{t("swapPlayers")}</span>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              dispatch({ type: "prepareNewRound" });
              notify(t("toast.newRound"), { undoable: true });
            }}
          >
            {t("prepareNewRound")}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              dispatch({ type: "healAllCharacters" });
              notify(t("toast.healedAll"), { undoable: true });
            }}
          >
            {t("healAllCharacters")}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              dispatch({ type: "fillAllEnergy" });
              notify(t("toast.filledEnergy"), { undoable: true });
            }}
          >
            {t("fillAllEnergy")}
          </Button>
          <Button size="sm" onClick={() => openSnapshotModal("export")}>
            <CodeIcon class="w-3.5 h-3.5" />
            <span>{t("openSnapshotModal")}</span>
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={!isDirty()}
            onClick={resetToInitial}
          >
            {t("resetToInitial")}
          </Button>
        </div>
      </GroupedSection>

      <GroupedSection title={t("extensionsSection")}>
        <div>
          <For each={gameState().extensions}>
            {(extension, index) => (
              <EntityRow
                title={
                  extension.definition.description ||
                  t("extensionFallback", { id: extension.definition.id })
                }
                subtitle={
                  extension.definition.description
                    ? t("extensionFallback", { id: extension.definition.id })
                    : t("noDescription")
                }
                onInspect={() =>
                  openModal(() => <ExtensionModal index={index()} />)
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
