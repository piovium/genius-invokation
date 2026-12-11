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
import type { GameConfig, PhaseType, VersionBehavior } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import {
  EDITABLE_PHASES,
  getInsufficientDiceOptions,
  getPhaseLabel,
  getPhaseShortLabel,
} from "../state/constants";
import {
  clearBattlefield,
  fillAllEnergy,
  healAllCharacters,
} from "../state/ops";
import {
  Button,
  DisclosureSection,
  EmptyState,
  FormRow,
  GroupedSection,
  InspectorHeader,
  NumberStepper,
  RawJsonEditor,
  SegmentedControl,
  SelectField,
  Switch,
} from "../ui/Controls";
import { ConfirmModal, Modal, useModalContext } from "../ui/Dialog";
import { ChevronRightIcon } from "../ui/Icons";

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

function ExtensionJsonModal(props: { extensionId: number }) {
  const { gameState, updateState, t } = useStateEditorContext();
  const { close } = useModalContext();
  const extension = () =>
    gameState().extensions.find((ext) => ext.definition.id === props.extensionId);
  return (
    <Show
      when={extension()}
      fallback={
        <Modal
          title={t("extensionFallback", { id: props.extensionId })}
          size="sm"
          footer={<Button onClick={close}>{t("close")}</Button>}
        >
          <EmptyState title={t("entityNotFound")} />
        </Modal>
      }
    >
      {(ext) => (
        <Modal
          title={
            ext().definition.description ||
            t("extensionFallback", { id: props.extensionId })
          }
          subtitle={`Extension #${props.extensionId}`}
          size="md"
          footer={<Button variant="primary" onClick={close}>{t("done")}</Button>}
        >
          <RawJsonEditor
            value={ext().state}
            ariaLabel={
              ext().definition.description ||
              t("extensionFallback", { id: props.extensionId })
            }
            rows={12}
            onChange={(nextVal) => {
              const extId = props.extensionId;
              updateState((draft) => {
                const target = draft.extensions.find(
                  (item) => item.definition.id === extId,
                );
                if (!target) {
                  return false;
                }
                target.state = nextVal;
              });
            }}
          />
        </Modal>
      )}
    </Show>
  );
}

export function GlobalInspector(props: { hasInitialValue: boolean }) {
  const { gameState, updateState, openModal, notify, t } =
    useStateEditorContext();
  const [scenarioTarget, setScenarioTarget] = createSignal<"both" | 0 | 1>(
    "both",
  );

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
  const scenarioTargetOptions = createMemo(() => [
    { value: "both" as const, label: t("targetBoth") },
    { value: 0 as const, label: t("targetPlayer0") },
    { value: 1 as const, label: t("targetPlayer1") },
  ]);
  const insufficientDiceOptions = createMemo(() =>
    getInsufficientDiceOptions(t),
  );

  const minRound = () =>
    gameState().phase === "initHands" || gameState().phase === "initActives"
      ? 0
      : 1;

  const updateConfig = <K extends keyof GameConfig>(
    key: K,
    value: GameConfig[K],
  ) =>
    updateState((draft) => {
      draft.config = { ...draft.config, [key]: value };
    });

  const updateVersionBehavior = <K extends keyof VersionBehavior>(
    key: K,
    value: VersionBehavior[K],
  ) =>
    updateState((draft) => {
      draft.versionBehavior = { ...draft.versionBehavior, [key]: value };
    });

  const openExtensionModal = (extensionId: number) => {
    openModal(() => <ExtensionJsonModal extensionId={extensionId} />);
  };

  return (
    <div class="space-y-5">
      <InspectorHeader title={t("globalInspectorTitle")} />

      <GroupedSection title={t("matchProgress")}>
        <FormRow stacked label={t("currentPhase")}>
          <SegmentedControl
            size="sm"
            ariaLabel={t("currentPhase")}
            value={gameState().phase}
            options={phaseOptions()}
            onChange={(phase) =>
              updateState((draft) => {
                draft.phase = phase;
              })
            }
          />
        </FormRow>

        <FormRow label={t("prevPhase")}>
          <SelectField
            aria-label={t("prevPhase")}
            value={gameState().prevPhase ?? ""}
            onChange={(e) => {
              const val = e.currentTarget.value;
              updateState((draft) => {
                draft.prevPhase = val === "" ? null : (val as PhaseType);
              });
            }}
          >
            <option value="">{t("none")}</option>
            <For each={EDITABLE_PHASES}>
              {(phase) => <option value={phase}>{getPhaseLabel(phase, t)}</option>}
            </For>
          </SelectField>
        </FormRow>

        <FormRow label={t("currentTurn")}>
          <SegmentedControl
            ariaLabel={t("currentTurn")}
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

        <FormRow stacked label={t("randomSeed")}>
          <div class="flex items-center justify-between gap-2">
            <NumberStepper
              ariaLabel={t("randomSeed")}
              hideSteppers
              widthClass="w-36"
              value={gameState().config.randomSeed}
              onChange={(seed) => updateConfig("randomSeed", seed)}
            />
            <Button
              size="sm"
              onClick={() =>
                updateConfig(
                  "randomSeed",
                  Math.floor(Math.random() * 0x100000000),
                )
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
            aria-label={t("insufficientDice")}
            value={gameState().config.unexpectedInsufficientDice}
            onChange={(e) =>
              updateConfig(
                "unexpectedInsufficientDice",
                e.currentTarget.value as GameConfig["unexpectedInsufficientDice"],
              )
            }
          >
            <For each={insufficientDiceOptions()}>
              {(opt) => <option value={opt.value}>{opt.label}</option>}
            </For>
          </SelectField>
        </FormRow>

        <FormRow label={t("hostRelatedExecution")}>
          <Switch
            ariaLabel={t("hostRelatedExecution")}
            checked={gameState().config.hostRelatedExecution}
            onChange={(enabled) =>
              updateConfig("hostRelatedExecution", enabled)
            }
          />
        </FormRow>

        <Show when={gameState().config.hostRelatedExecution}>
          <FormRow label={t("hostWho")}>
            <SegmentedControl
              ariaLabel={t("hostWho")}
              value={gameState().config.hostWho}
              options={playerOptions()}
              onChange={(who) => updateConfig("hostWho", who)}
            />
          </FormRow>
        </Show>
      </GroupedSection>

      <DisclosureSection title={t("advancedConfigTitle")}>
        <For each={NUMERIC_CONFIG_FIELDS}>
          {(field) => (
            <FormRow label={field.key}>
              <NumberStepper
                ariaLabel={field.key}
                min={field.min}
                value={gameState().config[field.key]}
                onChange={(val) => updateConfig(field.key, val)}
              />
            </FormRow>
          )}
        </For>
        <FormRow label="randomElementIncludesOmni">
          <Switch
            ariaLabel="randomElementIncludesOmni"
            checked={gameState().config.randomElementIncludesOmni}
            onChange={(checked) =>
              updateConfig("randomElementIncludesOmni", checked)
            }
          />
        </FormRow>
        <FormRow label="defaultRecreateBehavior">
          <SegmentedControl
            size="sm"
            ariaLabel="defaultRecreateBehavior"
            value={gameState().versionBehavior.defaultRecreateBehavior}
            options={[
              { value: "takeMax" as const, label: "takeMax" },
              { value: "overwrite" as const, label: "overwrite" },
            ]}
            onChange={(value) =>
              updateVersionBehavior("defaultRecreateBehavior", value)
            }
          />
        </FormRow>
        <FormRow label="foodOmitInjuredOnly">
          <Switch
            ariaLabel="foodOmitInjuredOnly"
            checked={gameState().versionBehavior.foodOmitInjuredOnly}
            onChange={(checked) =>
              updateVersionBehavior("foodOmitInjuredOnly", checked)
            }
          />
        </FormRow>
        <FormRow label="discardMaxCostHandsAbortPreview">
          <Switch
            ariaLabel="discardMaxCostHandsAbortPreview"
            checked={gameState().versionBehavior.discardMaxCostHandsAbortPreview}
            onChange={(checked) =>
              updateVersionBehavior("discardMaxCostHandsAbortPreview", checked)
            }
          />
        </FormRow>
        <FormRow label="diceCostApplyAttachments">
          <Switch
            ariaLabel="diceCostApplyAttachments"
            checked={gameState().versionBehavior.diceCostApplyAttachments}
            onChange={(checked) =>
              updateVersionBehavior("diceCostApplyAttachments", checked)
            }
          />
        </FormRow>
      </DisclosureSection>

      <GroupedSection
        title={t("scenarioToolsTitle")}
        actions={
          <SegmentedControl
            size="sm"
            ariaLabel={t("scenarioToolsTitle")}
            value={scenarioTarget()}
            options={scenarioTargetOptions()}
            onChange={setScenarioTarget}
          />
        }
      >
        <div class="p-3 flex flex-wrap gap-1.5">
          <Button
            size="sm"
            class="flex-1 min-w-[5.5rem]"
            onClick={() => {
              const target = scenarioTarget();
              const who = target === "both" ? undefined : target;
              updateState((draft) => healAllCharacters(draft, who));
              notify(t("toast.healedAll"));
            }}
          >
            {t("healAllCharacters")}
          </Button>
          <Button
            size="sm"
            class="flex-1 min-w-[5.5rem]"
            onClick={() => {
              const target = scenarioTarget();
              const who = target === "both" ? undefined : target;
              updateState((draft) => fillAllEnergy(draft, who));
              notify(t("toast.filledEnergy"));
            }}
          >
            {t("fillAllEnergy")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            class="flex-1 min-w-[5.5rem]"
            onClick={() => {
              const target = scenarioTarget();
              const who = target === "both" ? undefined : target;
              openModal(() => (
                <ConfirmModal
                  title={t("clearBattlefieldConfirmTitle")}
                  message={t("clearBattlefieldConfirmMessage")}
                  confirmLabel={t("clearBattlefield")}
                  confirmTone="danger"
                  onConfirm={() => {
                    updateState((draft) => clearBattlefield(draft, who));
                    notify(t("toast.clearedBattlefield"), { undoable: true });
                  }}
                />
              ));
            }}
          >
            {t("clearBattlefield")}
          </Button>
        </div>
      </GroupedSection>

      <GroupedSection title={t("extensionsSection")}>
        <Show
          when={gameState().extensions.length > 0}
          fallback={<EmptyState title={t("extensionsEmpty")} />}
        >
          <For each={gameState().extensions}>
            {(extension) => (
              <button
                type="button"
                onClick={() => openExtensionModal(extension.definition.id)}
                class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--gi-editor-control-bg)] transition cursor-pointer"
              >
                <div class="min-w-0">
                  <div
                    title={
                      extension.definition.description ||
                      t("extensionFallback", { id: extension.definition.id })
                    }
                    class="text-[13px] font-medium truncate"
                  >
                    {extension.definition.description ||
                      t("extensionFallback", { id: extension.definition.id })}
                  </div>
                  <div class="text-[11px] text-[var(--gi-editor-text-secondary)]">
                    #{extension.definition.id}
                  </div>
                </div>
                <ChevronRightIcon class="w-4 h-4 text-[var(--gi-editor-text-tertiary)] shrink-0" />
              </button>
            )}
          </For>
        </Show>
      </GroupedSection>

      <DisclosureSection title={t("metadata")}>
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
            widthClass="w-28"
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
