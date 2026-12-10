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
import type { GameConfig, PhaseType } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import {
  EDITABLE_PHASES,
  EDITABLE_PHASE_SET,
  getInsufficientDiceOptions,
  getPhaseLabel,
  getPhaseShortLabel,
} from "../state/constants";
import {
  clearBattlefield,
  fillAllEnergy,
  healAllCharacters,
  prepareNewRound,
  swapPlayers,
} from "../state/mutations";
import type { EditablePhase } from "../state/types";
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
import { SnapshotModal } from "./modals/SnapshotModal";

type NumericConfigKey = {
  [K in keyof GameConfig]: GameConfig[K] extends number ? K : never;
}[keyof GameConfig];

const NUMERIC_CONFIG_FIELDS: readonly {
  readonly key: Exclude<NumericConfigKey, "randomSeed" | "hostWho">;
  readonly min: number;
}[] = [
  { key: "initialHandsCount", min: 0 },
  { key: "maxHandsCount", min: 0 },
  { key: "maxPileCount", min: 0 },
  { key: "maxRoundsCount", min: 2 },
  { key: "maxSupportsCount", min: 0 },
  { key: "maxSummonsCount", min: 0 },
  { key: "adventureSpotCandidatesCount", min: 0 },
  { key: "initialDiceCount", min: 0 },
  { key: "maxDiceCount", min: 0 },
];

export function GlobalInspector(props: { hasInitialValue: boolean }) {
  const {
    gameState,
    updateState,
    openModal,
    isDirty,
    notify,
    resetToInitial,
    t,
  } = useStateEditorContext();

  const phaseOptions = createMemo(() =>
    EDITABLE_PHASES.map((phase) => ({
      value: phase,
      label: getPhaseShortLabel(phase, t),
    })),
  );

  const prevPhaseOptions = createMemo(() => [
    { value: "" as const, label: t("none") },
    ...EDITABLE_PHASES.map((phase) => ({
      value: phase,
      label: getPhaseLabel(phase, t),
    })),
  ]);

  const playerOptions = createMemo(() => [
    { value: 0 as const, label: t("playerLabel", { who: 0 }) },
    { value: 1 as const, label: t("playerLabel", { who: 1 }) },
  ]);

  const recreateBehaviorOptions = createMemo(() => [
    { value: "takeMax" as const, label: "takeMax" },
    { value: "overwrite" as const, label: "overwrite" },
  ]);

  const insufficientDiceOptions = createMemo(() =>
    getInsufficientDiceOptions(t),
  );

  const minRound = () =>
    gameState().phase === "initHands" || gameState().phase === "initActives"
      ? 0
      : 1;

  return (
    <div class="space-y-5">
      <InspectorHeader title={t("globalInspectorTitle")} />

      <GroupedSection title={t("matchProgress")}>
        <FormRow label={t("currentPhase")}>
          <SegmentedControl
            value={gameState().phase}
            options={phaseOptions()}
            onChange={(phase) => {
              if (EDITABLE_PHASE_SET.has(phase)) {
                updateState((draft) => {
                  draft.phase = phase as EditablePhase;
                });
              }
            }}
          />
        </FormRow>

        <FormRow label={t("prevPhase")}>
          <SelectField
            ariaLabel={t("prevPhase")}
            value={gameState().prevPhase ?? ""}
            options={prevPhaseOptions()}
            onChange={(value) =>
              updateState((draft) => {
                draft.prevPhase = value === "" ? null : (value as PhaseType);
              })
            }
          />
        </FormRow>

        <FormRow label={t("currentTurn")}>
          <SegmentedControl
            value={gameState().currentTurn}
            options={playerOptions()}
            onChange={(who) =>
              updateState((draft) => {
                draft.currentTurn = who;
              })
            }
          />
        </FormRow>

        <FormRow label={t("roundNumber")}>
          <NumberStepper
            ariaLabel={t("roundNumber")}
            value={gameState().roundNumber}
            min={minRound()}
            max={Math.max(1, gameState().config.maxRoundsCount - 1)}
            onChange={(roundNumber) =>
              updateState((draft) => {
                draft.roundNumber = roundNumber;
              })
            }
          />
        </FormRow>

        <FormRow label={t("randomSeed")}>
          <div class="flex flex-wrap items-center justify-end gap-1.5">
            <NumberStepper
              ariaLabel={t("randomSeed")}
              hideSteppers
              widthClass="w-40"
              value={gameState().config.randomSeed}
              onChange={(seed) =>
                updateState((draft) => {
                  draft.config = { ...draft.config, randomSeed: seed };
                })
              }
            />
            <Button
              size="sm"
              onClick={() =>
                updateState((draft) => {
                  draft.config = {
                    ...draft.config,
                    randomSeed: Math.floor(Math.random() * 0x100000000),
                  };
                })
              }
            >
              {t("randomizeSeed")}
            </Button>
          </div>
        </FormRow>
      </GroupedSection>

      <GroupedSection title={t("settlementConfig")}>
        <FormRow label={t("insufficientDice")}>
          <SelectField
            ariaLabel={t("insufficientDice")}
            value={gameState().config.unexpectedInsufficientDice}
            options={insufficientDiceOptions()}
            onChange={(behavior) =>
              updateState((draft) => {
                draft.config = {
                  ...draft.config,
                  unexpectedInsufficientDice: behavior,
                };
              })
            }
          />
        </FormRow>

        <FormRow label={t("hostRelatedExecution")}>
          <Switch
            ariaLabel={t("hostRelatedExecution")}
            checked={gameState().config.hostRelatedExecution}
            onChange={(enabled) =>
              updateState((draft) => {
                draft.config = {
                  ...draft.config,
                  hostRelatedExecution: enabled,
                };
              })
            }
          />
        </FormRow>

        <Show when={gameState().config.hostRelatedExecution}>
          <FormRow label={t("hostWho")}>
            <SegmentedControl
              value={gameState().config.hostWho}
              options={playerOptions()}
              onChange={(who) =>
                updateState((draft) => {
                  draft.config = { ...draft.config, hostWho: who };
                })
              }
            />
          </FormRow>
        </Show>
      </GroupedSection>

      <DisclosureSection title="GameConfig & VersionBehavior">
          <For each={NUMERIC_CONFIG_FIELDS} keyed={(field) => field.key}>
            {(field) => {
              const key = () => field().key;
              return (
                <FormRow label={key()}>
                  <NumberStepper
                    ariaLabel={key()}
                    min={field().min}
                    value={gameState().config[key()]}
                    onChange={(val) => {
                      const configKey = key();
                      updateState((draft) => {
                        draft.config = {
                          ...draft.config,
                          [configKey]: val,
                        };
                      });
                    }}
                  />
                </FormRow>
              );
            }}
          </For>
        <FormRow label="randomElementIncludesOmni">
          <Switch
            ariaLabel="randomElementIncludesOmni"
            checked={gameState().config.randomElementIncludesOmni}
            onChange={(checked) =>
              updateState((draft) => {
                draft.config = {
                  ...draft.config,
                  randomElementIncludesOmni: checked,
                };
              })
            }
          />
        </FormRow>
        <FormRow label="defaultRecreateBehavior">
          <SegmentedControl
            size="sm"
            value={gameState().versionBehavior.defaultRecreateBehavior}
            options={recreateBehaviorOptions()}
            onChange={(value) =>
              updateState((draft) => {
                draft.versionBehavior = {
                  ...draft.versionBehavior,
                  defaultRecreateBehavior: value,
                };
              })
            }
          />
        </FormRow>
        <FormRow label="foodOmitInjuredOnly">
          <Switch
            ariaLabel="foodOmitInjuredOnly"
            checked={gameState().versionBehavior.foodOmitInjuredOnly}
            onChange={(checked) =>
              updateState((draft) => {
                draft.versionBehavior = {
                  ...draft.versionBehavior,
                  foodOmitInjuredOnly: checked,
                };
              })
            }
          />
        </FormRow>
        <FormRow label="discardMaxCostHandsAbortPreview">
          <Switch
            ariaLabel="discardMaxCostHandsAbortPreview"
            checked={
              gameState().versionBehavior.discardMaxCostHandsAbortPreview
            }
            onChange={(checked) =>
              updateState((draft) => {
                draft.versionBehavior = {
                  ...draft.versionBehavior,
                  discardMaxCostHandsAbortPreview: checked,
                };
              })
            }
          />
        </FormRow>
        <FormRow label="diceCostApplyAttachments">
          <Switch
            ariaLabel="diceCostApplyAttachments"
            checked={gameState().versionBehavior.diceCostApplyAttachments}
            onChange={(checked) =>
              updateState((draft) => {
                draft.versionBehavior = {
                  ...draft.versionBehavior,
                  diceCostApplyAttachments: checked,
                };
              })
            }
          />
        </FormRow>
      </DisclosureSection>

      <GroupedSection title={t("scenarioToolsTitle")}>
        <div class="py-2 grid grid-cols-2 gap-2">
          <Button
            size="sm"
            onClick={() => {
              updateState(swapPlayers);
              notify(t("toast.swappedPlayers"));
            }}
          >
            <SwapIcon class="w-3.5 h-3.5" />
            <span>{t("swapPlayers")}</span>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              updateState(prepareNewRound);
              notify(t("toast.newRound"));
            }}
          >
            {t("prepareNewRound")}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              updateState((draft) => healAllCharacters(draft));
              notify(t("toast.healedAll"));
            }}
          >
            {t("healAllCharacters")}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              updateState((draft) => fillAllEnergy(draft));
              notify(t("toast.filledEnergy"));
            }}
          >
            {t("fillAllEnergy")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              updateState((draft) => clearBattlefield(draft));
              notify(t("toast.clearedBattlefield"));
            }}
          >
            {t("clearBattlefield")}
          </Button>
          <Button
            size="sm"
            onClick={() => openModal(() => <SnapshotModal />)}
          >
            <CodeIcon class="w-3.5 h-3.5" />
            <span>{t("openSnapshotModal")}</span>
          </Button>
          <Button
            size="sm"
            variant="danger"
            class="col-span-2"
            disabled={!isDirty()}
            onClick={resetToInitial}
          >
            {t("resetToInitial")}
          </Button>
        </div>
      </GroupedSection>

      <GroupedSection title={t("extensionsSection")}>
        <div>
          <For
            each={gameState().extensions}
            keyed={(ext) => ext.definition.id}
          >
            {(extension, index) => (
              <EntityRow
                title={
                  extension().definition.description ||
                  t("extensionFallback", { id: extension().definition.id })
                }
                subtitle={
                  extension().definition.description
                    ? t("extensionFallback", { id: extension().definition.id })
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
          <NumberStepper
            ariaLabel={t("randomIterator")}
            hideSteppers
            widthClass="w-32"
            min={0}
            value={gameState().iterators.random}
            onChange={(value) =>
              updateState((draft) => {
                draft.iterators = { ...draft.iterators, random: value };
              })
            }
          />
        </FormRow>
      </DisclosureSection>
    </div>
  );
}
