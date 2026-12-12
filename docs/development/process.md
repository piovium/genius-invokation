# 结算流程设计

本文描述 `@gi-tcg/core` 的结算流程，主要对应 `game/game.ts`、`engine/skill_resolver.ts`、`engine/event_batch.ts` 和 `engine/state_mutator.ts`。技能以不可变 `GameState` 和 `Mutation` 为基础收集状态变更与事件，随后由 `SkillResolver` 递归结算事件和请求。

```text
Game 阶段 / 玩家行动
        │
        ▼
SkillResolver.resolveSkill
  ├─ 执行技能定义，提交状态变更
  ├─ 处理技能产生的事件和请求（递归）
  └─ 若本次技能确实造成倒下，处理双方强制切人
        │
        ▼
StateMutator 通知前端、请求 Player IO、记录 Mutation 与详细日志
```

`Game` 不直接修改状态；它通过 `StateMutator` 应用 mutation。`StateMutator` 在普通通知时调用 `onNotify`，只在阶段切换、初始换牌等明确暂停点调用 `onPause`。技能与事件结算过程中不会因为每次 mutation 自动暂停。

## 游戏阶段

`Game.start()` 首先强制通知并暂停一次，之后循环执行当前阶段；每次阶段函数结束后变更 `phase`、清理已移除实体和阶段日志，再通知并暂停。

| 阶段          | 当前实现                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| `initHands`   | 双方依次抓初始手牌，暂停后并行选择换牌。初始手牌的入手牌事件延后收集。                                        |
| `initActives` | 双方并行选择初始出战角色，核心依次执行切换及其事件，随后回合数加一。                                            |
| `roll`        | 触发 `onRoundBegin`；双方依次处理 `modifyRoll`，随后并行生成骰子并重投。                                      |
| `action`      | 每回合进入时触发 `onActionPhase`。首个行动阶段在此结算初始角色激活和手牌入场。玩家处理准备技能或选择行动，直到双方都宣布结束。 |
| `end`         | 触发 `onEndPhase`；按当前行动方、另一方的顺序各抓 2 张牌；触发 `onRoundEnd`，清理轮次状态并进入下一掷骰阶段。 |
| `gameEnd`     | 结束对局，解析胜者或平局。                                                                                    |

行动阶段中，核心先处理 `onBeforeAction`，再检查首个可用的 `replaceAction` 技能；若存在便执行它并跳过玩家操作。否则，核心生成可用的技能、打牌、切人、元素调和和宣布结束行动，预计算修改与预览后请求玩家选择。选定后依次处理 `modifyAction0` 至 `modifyAction4`，校验并支付骰子和能量，执行实际行动，触发 `onAction`；非快速行动再切换行动方。

## 执行一个技能

`SkillResolver.resolveSkill(skillInfo, arg)` 按以下步骤执行。

1. 调用技能定义的 `action`，技能通过 `SkillContext` 产生状态变更和事件。
2. 结算最后一个事件批次并提交状态变更，按技能类型和状态变化发送 `skillUsed` 通知。角色主动技能在此时消耗可用的下落攻击资格。
3. 若为角色主动技能，记录本回合技能使用次数；在角色仍存活且技能允许时，获得 1 点充能，并在此处执行一次暂停回调。
4. 按技能上下文排好的顺序递归处理其事件列表。
5. 仅当**该次**技能的结果标记为造成了未被免除的倒下时，处理强制切换出战角色。

技能可以嵌套地通过 `requestUseSkill` 或其他请求发起新的技能；每一层都独立执行上述流程。若任何步骤把游戏阶段改为 `gameEnd`，`Game` 会中断当前阶段调用栈并结束对局。

## 技能返回事件的预处理

`EventBatch` 收集技能产生的事件和伤害记录。同一批次内，每个受伤目标生成一个伤害事件。技能可以调用 `eventBoundary()` 结算当前批次，技能正常结束时会自动结算最后一个批次。内联技能产生的事件并入所在批次。标准结算按以下顺序处理。

1. 对每个可能击倒角色的伤害，先以内联方式广播 `modifyZeroHealth`。若没有技能调用 `immune(...)`，立即将目标标记为倒下、清空其能量和元素附着、清除该角色的本回合技能记录，并设置玩家的 `hasDefeated` 标志。伤害事件按是否造成倒下分别暂存。
2. 收集待激活角色的 `onCharacterActivated`，再收集 `onHandCardInserted`（HCI）。两种事件均按照 `GameConfig.hostWho` 指定的房主一方、另一方的顺序收集，`hostWho` 默认为 `0`。角色按阵容顺序遍历。HCI 先遍历双方手牌，再遍历双方的 `removedEntities`，其中待处理的爆牌仍可触发 `drawCard`。收集到事件的角色和卡牌随即标记为 `EntryStatus.Settled`。
3. 若任一方已无存活角色，切换到 `gameEnd` 并设置胜者。双方同时无存活角色时为平局。
4. 每批事件依次追加到技能的返回列表，顺序为已入队的事件 → 角色激活 → HCI → 未致命伤害 → 致命伤害。`SkillResolver` 在技能提交后递归处理该列表。

`initHands`、`initActives` 和 `roll` 阶段跳过第 2 步。官方数据的 `BattleStartExtension` 响应 `onActionPhase`，在首个行动阶段开始时推动事件批次结算，从而收集初始角色和换牌后留在手牌区的待处理卡牌。

迁移旧配置时，删除 `hostRelatedExecution`，通过 `hostWho` 指定房主。

## 事件与请求

`SkillResolver.resolveEvents(...events)` 按列表顺序逐个处理，子事件会在当前位置递归完成后才继续后续事件。

- 对普通核心事件：先收集该事件的所有监听技能，再按 `allSkills` 的当前实体顺序逐一检查 filter 并结算。`onDispose` 会额外让刚被弃置的实体自身响应。
- 对 `requestReroll`、`requestSwitchHands`、`requestSelectCard`：调用相应 Player IO，再立即递归处理操作产生的事件；选牌完成后额外触发 `onSelectCard`。
- 对 `requestUseSkill`、`requestPlayCard`、`requestTriggerEndPhaseSkill`：验证当前可用对象后执行相应技能或实体操作，再递归处理其事件。
- 对 `requestAdventure`：若已有冒险地点则增加其 `exp`，否则在有空位时请求选择冒险地点；随后触发该地点的 `onAdventure`，若发生过选牌则最后触发 `onSelectCard`。

监听技能的收集包括扩展点和当前场上的实体，不包括 `removedEntities`。扩展点以当前行动方的出战角色作为 caller；实体的默认监听范围和细分事件过滤由数据定义层完成，参见[事件](./data/events.md)。

## 击倒出站角色后的选人

在递归处理完技能事件后，若该技能造成某方角色倒下：

1. 对双方当前出战角色分别检查；需要切人的玩家并行通过 IO 选择存活角色，并临时设置 `defeatedSwitching` 标志。
2. 通知双方选择结果。
3. 按当前行动方、另一方的顺序实际切换出战角色；每次切换都会触发并结算 `onSwitchActive`。
4. 恢复原先的 `defeatedSwitching` 标志。

`StateMutator.switchActive` 还会设置新出战角色的下落攻击资格，并把切人 mutation 通知给前端。若本次结算已经结束游戏，则不会进入此流程。
