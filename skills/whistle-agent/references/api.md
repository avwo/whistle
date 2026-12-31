# Whistle Local Agent API 参考（内部版）

> 依据内部 `whistle-2.10.x` 的 `bin/api` 模块源码整理，与公开文档（wproxy.org）相比，
> 内部版额外暴露了 `createUrl` / `getRootCA` / `saveSessions` / `network.request`(composer) /
> `abort` / `utils` 等能力，且部分返回结构与公开版略有差异，以本文件为准。

## 加载与调用
```js
const { spawnSync } = require('child_process');
const api = require(spawnSync('w2', ['root', 'bin/api']).stdout.toString().trim());
```
- 该模块对外暴露命名空间：`network` / `rules` / `values` / `plugins` / `utils`，以及若干顶层方法。
- **实现上**，`require` 进来的模块通过 HTTP 访问本地 Whistle 服务（默认 `127.0.0.1:8899`，
  host/port 取自 whistle 配置）。调用方只需当作本地模块使用，**无需关心端口 / token**。
- 前提：Whistle 客户端必须处于运行状态，否则所有方法 reject `No running Whistle client`。
- 版本要求：`>= 2.10.7`（skill 的 `loadApi()` 已做校验）。

---

## 版本来源策略（policy）

模块顶层暴露 `POLICY`（策略数组）、`getPolicy()`、`setPolicy(p)`。

- `POLICY` / 合法策略值：`cliClient`（默认，命令行优先、客户端兜底）、`cli`（只用命令行）、
  `clientCli`（客户端优先、命令行兜底）、`client`（只用客户端）。
- `setPolicy(p)`：设置版本来源策略；传入非法值回退为默认值 `cliClient`。
- `getPolicy()`：返回当前策略字符串。

## 顶层方法

| 方法 | 说明 | 返回 |
| --- | --- | --- |
| `isEnabledHTTPS()` / `isEnabledHttps()` | 是否开启 HTTPS 拦截 | `Promise<boolean>`（`data.enabled`） |
| `setEnableHTTPS(enabled)` / `setEnableHttps(enabled)` | 开关 HTTPS 拦截 | `Promise`（POST `intercept-https-connects`，`interceptHttpsConnects=1/0`） |
| `getRootCA()` | 获取根证书 | `Promise<Buffer>`（原始证书，type:`raw`） |
| `createFile(data)` | 创建临时文件；Buffer→`{base64}`，否则→`{value}` | `Promise<filepath>`（如 `temp/7d2e...`，供 `getFile` / `createUrl` 使用） |
| `getFile(filepath)` | 读临时文件 | `Promise<string>`（value） |
| `createUrl(sessions?)` | 生成打开 Whistle 界面的 URL / 客户端伪协议链接 | 不传参 → 默认界面；传 `network`/`rules`/`values`/`plugins` → 对应页面；传 sessions（抓包数据 / 本地目录 / 临时文件 / 64 位 hex / 远程 URL）→ 上传为临时文件并返回 `?dataUrl=` 链接。**链接形式由 `getOptions()` 是否设置 `isClient` 决定**：`cliClient` 策略回退到客户端时 → `whistle://client` 伪协议（页面用 `?page=`，如 `whistle://client?page=rules`，需客户端注册协议）；直接命中客户端（`client`/`clientCli`）或命令行（`cli`）→ `http://host:port/`（页面用 `#`，如 `#rules`）。 |

---

## network（网络与抓包）

| 方法 | 说明 | 返回 |
| --- | --- | --- |
| `getStatus()` | Whistle 运行状态 | `{ storage, name, version, ... }`（内部版额外含 `whistlePath`） |
| `getSessions(options)` | 拉取抓包记录（自动分页，每页最多 120） | session 数组 |
| `saveSessions(sessions, name?)` | 保存抓包记录到 Whistle 的 saved 列表 | `Promise<filename>`（`ec!==0` 时 reject） |
| `getSavedSessions(filename)` | 读取已保存的抓包（gzip 解压） | `Promise<array>` |
| `getFrames(options)` | 拉取 WebSocket/Socket 帧（**必填 `reqId`**） | frame 数组 |
| `request(options)` | **Composer**：经 Whistle 重放/发送请求 | 响应数据 |
| `abort(reqId)` | 中止请求（`reqId` 可为字符串或数组） | `Promise` |

### getSessions(options) 过滤参数
所有非空条件 **AND** 叠加；`method` / `statusCode` 多值之间 **OR**。
- `latest`：true 时忽略 `startId`/`startTime`，直接取最新
- `startId` / `startTime`：增量游标（取更靠近最新的一端）
- `type`：`JSON` / `HTML` / `CSS` / `JS` / `Font` / `Img` / `Media` / `WS` / `SSE` / `Tunnel` / `Wasm` / `Mock` / `Rules` / `Import` / `Composer` / `Error` / `captureError`
- `subUrl`：URL 包含该字符串（不区分大小写）
- `method`：字符串 / 数组 / 逗号分隔（`GET,POST`）
- `statusCode`：数字 / 数组 / 逗号分隔（`200,404`）
- `reqHeader` / `resHeader`：`{ name, subValue? }`，按头字段名（及可选子串值）匹配

### getFrames(options)
- 必填 `reqId`；可选 `count`(1–120，默认 120)、`latest`、`startId`、`startTime`、`from`(`client`/`server`)

### request(options) — Composer
- 字段：`url`、`method`、`headers`、`body`(string|Buffer)、`base64`、`rules`、`repeatCount`(times)、
  `disabledGlobalRules`、`useH2`/`enableH2`、`needResponse`(默认 true)

---

## rules（规则管理）

| 方法 | 说明 |
| --- | --- |
| `getStatus()` | 规则引擎状态（`rules/status`） |
| `turnOff()` / `turnOn()` | 全局禁用 / 启用全部规则（`disabledAllRules=1/0`） |
| `isMultiSelect()` | 是否多选（`data.multiSelect`） |
| `setMultiSelect(b)` | 设置多选（`allowMultipleChoice=`） |
| `setLaterFirst(b)` | 后置规则优先（`backRulesFirst=`） |
| `getList()` | 规则列表 → `{ name, value: item.data||'', selected }[]` |
| `add(name, value, selected)` | 新增规则；`selected` 也可为 `{ selected, addToTop/top }`（CLI: `--no-select` / `--top`） |
| `get(name)` | 取规则内容（`rules/value?name=`） |
| `select(name)` | 选中规则（`rules/select2`）→ 成功布尔 |
| `unselect(name)` | 取消选中；`name` 为 `undefined` 时取消全部（`rules/unselect2`） |
| `moveToTop(name)` | 移到列表顶部（`rules/move-top`） |

---

## values（Values 管理）

| 方法 | 说明 |
| --- | --- |
| `getList()` | Values 列表 → `{ name, value: item.data||'' }[]` |
| `get(name)` | 取单个 Value（`values/value?key=`） |
| `add(name, value)` | 新增 Value（`values/add`） |

---

## plugins（插件管理）

| 方法 | 说明 |
| --- | --- |
| `getStatus()` | 插件状态 → `{ disabled, list: [...] }` |
| `turnOff()` / `turnOn()` | 禁用 / 启用全部插件 |
| `getList()` | 插件列表（数组，`plugins/list`） |
| `get(name)` | 插件详情（`plugins/plugin?name=` → `data.plugin`） |
| `select(name)` | 启用插件（`disablePlugin(name,false)` → 返回 `exists`） |
| `unselect(name)` | 禁用插件（`disablePlugin(name,true)` → 返回 `exists`） |

---

## utils（抓包数据处理）

| 方法 | 说明 |
| --- | --- |
| `getReqBody(session)` / `getResBody(session)` | 取请求/响应体文本 |
| `getReqJson(session)` / `getResJson(session)` | 解析请求/响应体为 JSON（需为 JSON 内容） |
| `getRawReq(session)` / `getRawRes(session)` | 重建原始 HTTP 报文（含行/头/体） |
| `getRules(rules)` | 从 session 的 rules 提取规则原始串数组 |
| `getTimings(session)` | 耗时分析：`{ start, ttfb, dns, connect, request, response, download, total }` |
| `isUtf8(buf)` / `getText` / `getUtf8Buf` / `createPattern` | 编码/文本工具 |

> 这些 `utils` 方法非常适合配合 `sessions` 输出做二次分析，例如抽取某请求的响应 JSON 或耗时。
