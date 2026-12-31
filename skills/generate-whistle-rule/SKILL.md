---
name: generate-whistle-rule
description: >-
  Generate Whistle proxy rule strings from natural-language descriptions. Use
  when the user describes proxy/mock/rewrite requirements in words and wants the
  corresponding Whistle rule text, e.g. "mock 这个接口返回 403", "把请求代理到
  127.0.0.1:3000", "给 POST 请求加一个请求头", "延迟响应 2 秒". Produces rule
  text only; to apply a rule to a running Whistle instance use the separate
  `whistle-agent` skill. Trigger phrases: "生成规则", "whistle 规则", "代理规则",
  "mock", "重写", "rewrite", "转发", "映射".
agent_created: true
---

# Generate Whistle Rule

把用户的自然语言需求转换成一段合法的 **Whistle 规则字符串**。只负责"生成规则文本"，
不负责把规则写进正在运行的 Whistle（那是 `whistle-agent` skill 的职责）。

## 工作流

1. 从用户输入中抽取**匹配条件** → 数组 `patternList`
2. 从用户输入中抽取**操作** → 数组 `operationList`
3. 调用脚本 `createRule(patternList, operationList)` 生成规则文本
4. 把规则文本输出给用户（不要自行添加解释性文字到规则里）

所有规则生成都通过 `<skill_dir>/scripts/index.mjs` 完成，禁止手写规则串或在对话里
心算——脚本负责 URL 规范化、关键字转正则、过滤器拼接、随机 key 与内联值转义。

## 第 1 步：抽取 patternList（匹配条件）

从用户文字里识别下列意图，生成对应的对象放入 `patternList`（可多个）。
`exclude: true` 表示"排除/不匹配"，其余为"匹配"。

| 用户意图 | 生成的对象 |
| --- | --- |
| URL 中包含关键字（忽略大小写） | `{ name: 'keyword', value: '关键字' }` |
| 排除 URL 中包含关键字 | `{ name: 'keyword', value: '关键字', exclude: true }` |
| 匹配域名 / 域名:端口 / 路径 | `{ name: 'url', value: 'example.com:8080/path' }` |
| 排除域名 / 路径 | `{ name: 'url', value: 'example.com/path', exclude: true }` |
| URL 正则匹配 / 排除 | `{ name: 'url', value: '/regex/i' }`（排除加 `exclude: true`） |
| 请求方法关键字 / 排除 | `{ name: 'method', value: 'GET' }`（排除加 `exclude: true`） |
| 请求方法正则 / 排除 | `{ name: 'method', value: '/^(GET\|POST)$/i' }`（排除加 `exclude: true`） |
| 指定请求头内容关键字 / 排除 | `{ name: 'reqHeaders', key: 'header-name', value: '关键字' }` |
| 指定请求头内容正则 / 排除 | `{ name: 'reqHeaders', key: 'header-name', value: '/regex/i' }` |
| 请求体内容关键字 / 排除 | `{ name: 'body', value: '关键字' }` |
| 请求体内容正则 / 排除 | `{ name: 'body', value: '/regex/i' }` |
| 响应状态码关键字 / 排除 | `{ name: 'statusCode', value: '404' }` |
| 响应状态码正则 / 排除 | `{ name: 'statusCode', value: '/^4\\d\\d$/i' }` |
| 指定响应头内容关键字 / 排除 | `{ name: 'resHeaders', key: 'header-name', value: '关键字' }` |
| 指定响应头内容正则 / 排除 | `{ name: 'resHeaders', key: 'header-name', value: '/regex/i' }` |

**关键约定**

- 上表的"关键字"由脚本统一转成忽略大小写的正则（`/keyword/i`），要精确匹配请用正则对象写法。
- `name` 支持别名：`url`←`keyword`；`m`←`method`；`b`←`body`/`reqBody`；`s`←`statusCode`/`status`；
  `reqH`←`reqHeaders`；`resH`←`resHeaders`。优先用表里的规范名。
- `value` 必须是**不含空白字符**的非空字符串、布尔或数字；含空格的会被忽略（关键字场景用正则代替）。
- `key` 仅对 `reqHeaders` / `resHeaders` 有效，必须是合法 HTTP token（小写规范化）。
- 若没有匹配条件但只有操作，`patternList` 传 `[]` 或省略，脚本会自动用 `*` 兜底。

## 第 2 步：抽取 operationList（操作）

从用户文字里识别下列意图，生成字符串或 `{ name, value }` 对象放入 `operationList`。

### 直接字符串类（`op://value` 形式）

| 用户输入 | 字符串 |
| --- | --- |
| 设置目标服务器 IP / 域名 / 端口 | `host://ip:端口`、`host://域名:端口`、`host://ip`、`host://域名` |
| HTTP 代理 | `proxy://ip:端口`、`proxy://域名:端口` |
| HTTPS 代理 | `https-proxy://ip:端口`、`https-proxy://域名:端口` |
| SOCKS 代理 | `socks://ip:端口`、`socks://域名:端口` |
| 延迟请求 / 限制请求速度 | `reqDelay://毫秒数`、`reqSpeed://kb/s` |
| 延迟响应 / 限制响应速度 | `resDelay://毫秒数`、`resSpeed://kb/s` |
| 修改请求 URL | `新请求URL` |
| 删除请求 URL 参数 | `delete://urlParams.key` |
| 删除请求 Cookie | `delete://reqCookies.key` |
| 删除请求头 | `delete://reqHeaders.key` |
| 删除请求体字段 | `delete://reqBody.x.y.z` |
| 删除响应 Cookie / 响应头 / 响应体字段 | `delete://resCookies.key`、`delete://resHeaders.key`、`delete://resBody.x.y.z` |
| 修改请求方法 | `method://新方法` |
| 设置请求 / 响应类型头 | `reqType://新类型`、`resType://新类型` |
| 直接返回状态码 / 替换状态码 | `statusCode://状态码`、`replaceStatus://新状态码` |
| 响应跨域（不登录态 / 登录态） | `resCors://*`、`resCors://enable` |
| 缓存（不缓存 / 缓存秒数） | `cache://no`、`cache://缓存秒数` |
| 操作 WebSocket/TCP 帧 | `frameScript://filepath` 或用对象形式传脚本 |
| Mock 响应（默认 200，可配 `replaceStatus`） | `file://filepath`、`file://url` 或对象形式传内容 |
| Mock JSONP | `tpl://filepath`、`tpl://url` 或对象形式 |
| 让 host 与 proxy 同时生效 | `lineProps://proxyHost` |
| 启用功能 | `enable://gzip`、`enable://hide`、`enable://capture`、`enable://abortReq`、`enable://abortRes` |
| 调试 DOM / 获取 console 日志 | `weinre://id`、`log://id` 或对象形式注入脚本 |
| TLS 选项 | `tlsOptions://cipher` 或对象形式 |
| 服务端 / 网页端重定向 | `redirect://新地址`、`locationHref://新地址` |
| 自定义列表样式 | `style://color=红&fontStyle=bold&bgColor=@fff` |
| 替换请求 / 响应头内容 | `headerReplace://req.字段:子串=新串`、`headerReplace://res.字段:正则=新串` |
| 交给插件处理 / 定制 TLS 证书 | `pipe://plugin-name`、`sniCallback://plugin-name` |
| 插件环境变量 / 引用规则文件 | `%plugin-name=value`、`@fiepath`、`@url` |

### 对象类（`{ name, value }`，value 会转成内联值块）

value 可以是字符串、JSON 对象或数组；脚本会序列化并用随机 key 生成内联代码块，
规则里写 `name://key`，内容附在规则下方。

| 用户输入 | 对象 |
| --- | --- |
| 设置 PAC 脚本 | `{ name: 'pac', value: 'PAC脚本' }` |
| 格式化修改请求参数 | `{ name: 'urlParams', value: { a: '1', b: '2' } }` |
| 修改请求 Cookie | `{ name: 'reqCookies', value: { k: 'v' } }` |
| 修改 UA | `{ name: 'ua', value: '新UA' }` |
| 修改任意请求头 | `{ name: 'reqHeaders', value: { k: 'v' } }` |
| 修改请求表单/JSON | `{ name: 'reqMerge', value: { k: 'v', nested: { k2: 'v2' } } }` |
| 替换整个请求内容 | `{ name: 'reqBody', value: '新请求文本/JSON对象' }` |
| 替换局部请求内容 | `{ name: 'reqReplace', value: { '旧子串': '新串', '/regex/': '新串' } }` |
| 修改响应 Cookie | `{ name: 'resCookies', value: { k: 'v', k2: { value: 'v2', maxAge: 60, httpOnly: true } } }` |
| 修改响应头 | `{ name: 'resHeaders', value: { k: 'v' } }` |
| 修改响应 JSON | `{ name: 'resMerge', value: { k: 'v', nested: { k2: 'v2' } } }` |
| 替换整个响应内容 | `{ name: 'resBody', value: '新响应文本/JSON对象' }` |
| 替换局部响应内容 | `{ name: 'resReplace', value: { '旧子串': '新串' } }` |
| 请求内容前注入 / 后追加 | `{ name: 'reqPrepend'/'reqAppend', value: '内容' }` |
| 响应内容前注入 / 后追加 | `{ name: 'resPrepend'/'resAppend', value: '内容' }` |
| HTML 前注入 / 替换 / 后追加 | `{ name: 'htmlPrepend'/'htmlBody'/'htmlAppend', value: '内容' }` |
| JS 前注入 / 替换 / 后追加 | `{ name: 'jsPrepend'/'jsBody'/'jsAppend', value: '内容' }` |
| CSS 前注入 / 替换 / 后追加 | `{ name: 'cssPrepend'/'cssBody'/'cssAppend', value: '内容' }` |
| 帧脚本 / 请求脚本 / 响应脚本 | `{ name: 'frameScript'/'reqScript'/'resScript', value: '脚本' }` |
| 注入采集脚本 | `{ name: 'log', value: '在 log 前注入的脚本' }` |
| 客户端证书 / TLS 选项 | `{ name: 'tlsOptions', value: { passphrase: '密码', pfx: '...' } }` |

**注意**

- 用户原文写的 `mame` 是笔误，一律用 `name`。
- 含空格/换行的内容（脚本、JSON、HTML、大段文本）必须用对象形式；字符串形式只适合
  不含空白字符的值。

## 第 3 步：调用脚本生成规则

把两个数组放进一个 JSON 对象，通过 stdin 传给脚本（`$SKILL_DIR` 为本 skill 目录）：

```
printf '%s' '{"patternList":[...],"operationList":[...]}' | node <skill_dir>/scripts/index.mjs
```

脚本的 stdout 就是最终规则文本（包含必要的内联值代码块）。若 JSON 非法或参数错误，
脚本会输出 `ERR: ...` 并以非 0 退出。

示例：

```
printf '%s' '{"patternList":[{"name":"url","value":"api.foo.com"}],"operationList":[{"name":"resBody","value":"{\"ok\":true}"},"statusCode://200"]}' | node <skill_dir>/scripts/index.mjs
```

输出：

```
api.foo.com statusCode://200 resBody://resBody_1a2b3c

```` resBody_1a2b3c
{"ok":true}
````
```

## 第 4 步：交付

- 把规则文本原样展示给用户，可用代码块展示。
- 不要往规则文本里加注释或说明；解释放在规则外面。
- 如果用户要求"直接生效/添加规则"，切换到 `whistle-agent` skill 用 `add-rule` 写入。
