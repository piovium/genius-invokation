# Bot 接入指南

Bot 是由开发者自行运行的程序。它通过 HTTP 长轮询接收房主的邀请，接受后通过 SSE 获取对局状态和行动请求，再用 HTTP 提交决策。

## 创建 Bot

登录后，在个人信息的「Bot 管理」中点击「新建 Bot」。记下 Bot ID，立即保存 API Key（**无法再次查看**，丢失后可轮换）

以下 API 有 JSON 请求体时都加上 `Content-Type: application/json`

## 上线并等待邀请

先调用 `GET /api/profiles` 获取可用规则。雨酱牌保证该规则列表长期内不会改动，通常只需访问一次保存即可。记你要支持的规则为 `<supportProfileId>`，如 `official-v7.3.0`。

首次向 `POST /api/bots/:botId/poll` 提交完整配置：

```json
Authorization: Bearer <apiKey>

{
  "assignable": true,
  "config": {
    "profileIds": ["<supportProfileId>"],
    "variants": [{ "id": "random", "name": "随机策略" }],
    "presetDecks": [],
    "acceptCustomDeck": true
  }
}
```

- `profileIds` 和 `variants` 至少各有一项。房主可以选择策略，Bot 按 `variantId` 决定如何行动。
- `presetDecks` 中每项为 `{ "id": "deck1", "name": "示例", "code": "<牌组分享码>" }`，名称可省略。策略和预设牌组的 ID 在各自列表内必须唯一。
- `acceptCustomDeck` 默认为 `false`，此时必须提供至少一套预设牌组。

服务端返回 `{ "configHash": "...", "invitations": [] }`。保存 Hash 后，后续向同一接口带 API Key 发送 `{ "configHash": "...", "assignable": true }`。配置变更或轮询返回 HTTP 409 时，重新提交完整配置。

保持一个轮询循环，每次返回后及时发起下一次请求。长轮询最多等待 20 秒，客户端超时应留出余量。服务端连续 45 秒未收到有效轮询就会视为不再活跃

**每次轮询都要显式设置 `assignable: true` 才能接收邀请。** 如果你的 Bot 资源满了（忙碌）传 `false` 并继续轮询即可，用户能看到你的 Bot 处于忙碌状态但无法新建对局。


## 处理邀请

`invitations` 包含所有待处理邀请。同一邀请可能多次出现，按 `id` 去重。每项包含：

- `id`、`roomId`、`expiresAt`。邀请自创建起 45 秒后过期。
- `configHash`、`profileId`、`variantId`。按邀请创建时的配置解释策略和牌组。如果 configHash 和你预期的不对可以直接拒绝
- `deck`。预设牌组为 `{ "kind": "preset", "presetId": "deck1" }`，自选牌组为 `{ "kind": "custom", "code": "<牌组分享码>" }`

在过期前向 `/api/bots/:botId/invitations/:invitationId` 下的一个接口发送请求：

| 操作 | 请求 | 成功响应 |
| --- | --- | --- |
| 接受 | `POST …/accept`，无需请求体 | `{ "playerId": "bot-…", "accessToken": "…" }` |
| 拒绝 | `POST …/reject`，提交 `{}` 或 `{ "reason": "当前对局已满" }` | HTTP 204 |

接受后雨酱牌将自动创建 playerId 并入房。每局的 playerId 和 accessToken 都是不同的。

## 接收状态并行动

以下接口均位于 `/api/rooms/:roomId/players/:playerId` 下，使用 **`Authorization: Bearer <accessToken>`** （刚刚邀请接受时返回的，注意不是你的主 API Key）。

以下 API 和游客/用户完全一致，应该不用过多赘述：

- `GET …/notification` 接受局面状态通知和行动请求，分为 `initialized` `notification` `rpc` `oppRpc` `error` 和 `ping` 这几种
- `POST …/actionResponse` 提交行动（`{ "id": 0, "response": "<base64-ed response>" }`），`id` 和 `notification` 中的 `type: rpc` 的 `id`一致

具体 notification / request / response 是 Base64 编码后的 Protobuf 文件，参考仓库代码即可。
