---
name: whistle-agent
description: >-
  This skill operates Whistle's local agent API to manage proxy rules, values,
  plugins, and captured traffic. Use it when the user wants to add/enable/select
  Whistle rules, manage Values, toggle or select plugins, inspect captured
  network sessions, or otherwise control the local Whistle proxy via the
  Whistle Local Agent API (requires whistle >= 2.10.7, loaded through
  `w2 root bin/api`). Trigger phrases include "whistle 规则", "抓包", "代理",
  "Whistle", "rule", "values", "plugin".
agent_created: true
---

# Whistle Agent

通过 Whistle **Local Agent API** 控制本地 Whistle 代理。该接口是一个本地 Node.js
模块——脚本先用 `w2 root bin/api` 取得模块路径再 `require`，随后直接调用其方法，
结果以 JSON 输出到 stdout。模块内部通过 HTTP 访问本地 Whistle 服务（默认
127.0.0.1:8899），调用方无需关心端口 / token。所有操作都经由
`scripts/whistle-api.js` 执行。

## 前置条件

- 已全局安装 whistle（`npm i -g whistle`）且版本 **>= 2.10.7**，且 `w2` 在 PATH 中。
- Whistle 客户端必须处于运行状态，否则所有调用会报 `No running Whistle client`。
- 若 whistle 装在非默认 node 下，确保 WorkBuddy 运行环境的 PATH 能命中 `w2`，
  否则把 `scripts/whistle-api.js` 里的 `'w2'` 换成绝对路径。

## 使用方式

运行脚本并解析其 JSON 输出（`skill_dir` 为本 skill 所在目录）：

```
node <skill_dir>/scripts/whistle-api.js <command> [args]
```

### 常用命令

- `status` — 运行状态与版本号
- `get-policy` / `set-policy <policy>` — 查看 / 设置版本来源策略（见下）
- `https` / `enable-https <true|false>` — 查看 / 设置 HTTPS 抓包
- `root-ca [--out file.crt]` — 获取根证书（默认输出 base64，加 `--out` 直接写文件）
- `create-file <content>` / `get-file <path>` — 创建 / 读取 Whistle 临时文件（content 含空格可用 stdin）
- `rules` / `get-rule <name>` — 列出规则 / 查看某规则内容
- `rule-status` — 规则引擎整体状态
- `add-rule <name> <value> [--no-select] [--top]` — 新增规则（默认选中；`--no-select` 只新增不选中；`--top` 置顶）；value 含空格或换行时改用 stdin：
  `printf '%s' "$VALUE" | node whistle-api.js add-rule NAME`
- `select-rule <name>` / `unselect-rule [name]` — 选中 / 取消规则（不传 name 取消全部；选中后自动启用规则引擎）
- `rules-on` / `rules-off` — 全局开 / 关规则引擎（不影响插件规则）
- `is-multiselect` / `set-multiselect <true|false>` / `set-later-first <true|false>` — 多选模式与后置规则优先
- `values` / `get-value <name>` / `add-value <name> <value>` — 管理 Values
- `plugins` / `plugin-list` / `get-plugin <name>` / `select-plugin <name>` / `unselect-plugin <name>` — 管理插件
- `turn-on-plugins` / `turn-off-plugins` — 全局启用 / 禁用所有插件
- `sessions [--latest] [--count N] [--type TYPE] [--subUrl URL] [--method GET,POST] [--status 200,404] [--startId ID] [--startTime MS] [--reqHeader name[:sub]] [--resHeader name[:sub]]` — 拉取抓包记录（自动分页、多条件 AND 过滤）；每条已格式化，含 `req/res.body`、`req/res.json`、`req/res.raw`、`timings`、`rawRules`
- `frames <reqId> [--latest] [--count N] [--startId ID] [--startTime MS] [--from client|server]` — 拉取某连接的 WebSocket / Socket 帧（自动分页，帧含 `body`/`json`）
- `save-sessions [name]` — 从 stdin 读取抓包 JSON 数组并保存到 Whistle（需管道输入）
- `get-saved <filename>` — 读取已保存的抓包记录
- `create-url [sessions]` — 生成打开 Whistle 界面的 URL / 客户端伪协议链接：
  - 不传参 → 默认界面地址（命令行模式 `http://host:port/`，客户端模式 `whistle://client`）
  - 传 `network` / `rules` / `values` / `plugins` → 打开对应页面（命令行模式 `http://host:port/#rules`，客户端模式 `whistle://client?page=rules`）
  - 传抓包数据 / 本地目录 / 临时文件 / 64 位 hex / 远程 URL → 上传为临时文件并返回带 `?dataUrl=` 的链接
  - 生成的链接用 `open <url>`（macOS）或系统浏览器打开即可
- `composer` — 从 stdin 读取请求配置 JSON，经 Whistle 重放 / 发送请求
- `abort <reqId>` — 中止请求（reqId 可逗号分隔多个）
- 单条 session 分析（从 stdin 读取单条 session JSON）：`session-res-json` / `session-req-json` / `session-timings` / `session-raw-req` / `session-raw-res`

## 版本来源策略（policy）

`set-policy` 决定 API 请求发往哪个 Whistle 实例（命令行启动的 vs 客户端启动的）：

- `cliClient`（默认）：命令行版本优先，客户端版本兜底
- `cli`：只使用命令行版本
- `clientCli`：客户端版本优先，命令行版本兜底
- `client`：只使用客户端版本

传入非法值会回退为默认策略 `cliClient`。`get-policy` 返回当前策略与可选值列表。

## 打开 Whistle 界面（createUrl）

`createUrl(sessions)` 生成的链接可直接交给系统浏览器 / `open` 打开，用于唤起 Whistle 界面。
链接形式取决于当前生效的版本来源策略（实测确认，内部由 `getOptions()` 是否设置 `isClient` 决定）：

- **`cliClient`（默认）**：命令行优先；当命令行不可用、回退到客户端时，返回
  `whistle://client` 伪协议，页面用 `?page=` 查询参数，如 `whistle://client?page=rules`。
  该伪协议由 Whistle 客户端注册，需客户端已安装并运行。
- **`client` / `clientCli`**：直接命中客户端实例，返回 `http://host:port/`，页面用 `#` 片段，
  如 `http://127.0.0.1:8100/#rules`。
- **`cli`**：命令行实例，返回 `http://host:port/`，如 `http://127.0.0.1:8899/#rules`。

> 简而言之：伪协议 `whistle://client` 出现在默认 `cliClient` 策略回退到客户端的场景；
> 显式指定客户端类策略（`client`/`clientCli`）时给的是普通 http 链接。

用法示例（生成后用 `open` 或浏览器打开）：

```
node <skill_dir>/scripts/whistle-api.js create-url          # 默认界面
node <skill_dir>/scripts/whistle-api.js create-url rules    # 规则页
node <skill_dir>/scripts/whistle-api.js create-url network  # 抓包页
```

> 环境适配：底层 `getOptions()` 用 `ps ... | grep node` 探活客户端；在某些禁用 `ps` 的
> 受限环境下会误报 `No running Whistle client`。本 skill 的 `create-url` 命令已内置打桩
> 绕过该探活（CLI 单次进程，无副作用），可直接生成链接。若 pid 文件指向的实例确实未运行，
> 普通 `http://host:port/#<page>` 链接仍可用浏览器直连（只要端口可达）。

## 安全须知

- `rules-off` 会**全局关闭**规则引擎，执行前务必确认用户意图。
- `composer` / `abort` 会实际发送或中断网络请求，属于写操作，执行前确认。
- 修改规则 / Values 前，先用 `rules` / `values` 读出现状，避免覆盖用户现有配置。
- HTTPS 抓包需先 `enable-https true` 并安装根证书。

## 详细 API 参考

需要更细的方法签名、参数与返回值结构时，读取 `<skill_dir>/references/api.md`。
