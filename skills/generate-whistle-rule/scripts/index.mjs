// 支持从本地文件或远程 URL 加载操作值的协议列表
const REMOTE_LOAD_PROTOS = ['reqHeaders', 'reqCors', 'reqCookies', 'pathReplace', 'urlParams',
  'reqMerge', 'reqReplace', 'auth', 'tlsOptions', 'reqBody', 'reqPrepend', 'reqAppend', 'resHeaders',
  'resCors', 'resCookies', 'resReplace', 'resMerge', 'trailers', 'resBody', 'resPrepend', 'resAppend',
  'htmlAppend', 'jsAppend', 'cssAppend', 'htmlBody', 'jsBody', 'cssBody', 'htmlPrepend', 'jsPrepend',
  'cssPrepend', 'frameScript', 'reqScript', 'resScript', 'log', 'file', 'tpl', 'xfile', 'xtpl', 'rawfile',
  'xrawfile', 'pac'];
// 匹配位置字段列表
var PATTERN_FIELDS = ['url', 'keyword', 'm', 'method', 'reqH', 'reqHeader', 'reqHeaders',
  'b', 'body', 'reqBody', 's', 'statusCode', 'status', 'resH', 'resHeader', 'resHeaders'];
// 随机 key 的递增索引，超过上限后回绕，避免长度无限增长
let randomIndex = 0;
// 形如 /pattern/i、/pattern/、/pattern/iu 等的正则字符串识别
const REG_EXP_RE = /^\/(.+)\/(i?u?|ui)$/;

function toHex(num) {
  return num.toString(16);
}

/**
 * 生成一个随机且尽量唯一的 key，用获取操作内容的标识。
 *
 * 组成：`prefix` + `_` + 十六进制递增索引 + 十六进制时间戳 + 十六进制随机数（不含扩展名）。
 * 递增索引超过 999999 时回绕为 0，避免长度无限增长。
 *
 * @param {string} [prefix] - key 前缀，缺省为 `'key'`。
 * @returns {string} 形如 `prefix_1a2b3c4d5e6f7a8` 的随机 key。
 */
function getRandomKey(prefix) {
  if (randomIndex > 999999) {
    randomIndex = 0;
  }
  return (prefix || 'key') + '_' + toHex(randomIndex++) + toHex(Date.now()) + toHex(Math.ceil(Math.random() * 1000000));
}

/**
 * 把 value 包装成一段以 key 命名的 Markdown 围栏代码块，用于在纯文本协议中内联传递内容。
 *
 * 围栏反引号数量从 3 开始动态计算：若 value 中已存在连续 N 个反引号，则围栏至少使用 N+1 个，
 * 保证围栏不会被内容中的反引号提前闭合。
 *
 * @param {string} value - 需要内联的内容。
 * @param {string} key - 代码块标识（通常为 {@link getRandomKey} 的返回值）。
 * @returns {string} 形如 "```` key\nvalue\n````" 的字符串。
 */
function getInlineValue(value, key) {
  let count = 3;
  let result = value.match(/^```+/mg);
  if (result) {
    result = result.map(function(item) {
      return item.length;
    });
    for (let i = 0, len = result.length; i <= len; i++) {
      if (result.indexOf(count) === -1) {
        break;
      }
      ++count;
    }
  }
  const boundary = Array(count + 1).join('`');
  return boundary + ' ' + key + '\n' + value + '\n' + boundary;
}

/**
 * 校验并规范化请求头 / 响应头的 key。
 *
 * 非字符串、或含 HTTP token 合法字符集（`\w` 及 `!#$%&'*+.^`|~-`）之外字符的 key 会被视为空，
 * 合法 key 统一转小写；最终为空则抛出异常。
 *
 * @param {string} key - 待校验的 header key。
 * @param {string} name - 字段名，仅用于拼接错误信息。
 * @returns {string} 小写后的合法 key。
 * @throws {Error} 当 key 缺失或非法时抛出。
 */
function getHeaderKey(key, name) {
  key = !key || typeof key !== 'string' || /[^\w!#$%&'*+.^`|~-]/.test(key) ? '' : key.toLowerCase();
  if (!key) {
    throw new Error(name + ' missing the required key field');
  }
  return key;
}

/**
 * 根据模式项生成过滤器协议串。
 *
 * 协议前缀由 `item.exclude` 决定：为 true 时是 `excludeFilter://`，否则是 `includeFilter://`。
 * 拼接规则：`protocol + name + (key ? '.' : ':') + (key ? key + ':' : '') + value`。
 * 例：`{ value: 'GET', exclude: false }` + `name='m'` → `includeFilter://m:GET`；
 *     `name='reqH'` + `key='user-agent'` → `includeFilter://reqH.user-agent:...`。
 *
 * @param {{ value: string, exclude?: boolean }} item - 模式项。
 * @param {string} [name] - 字段名（如 `m`、`reqH`）。
 * @param {string} [key] - header 类字段的 key。
 * @returns {string} 形如 `includeFilter://m:GET` 的过滤器串。
 */
function createFilter(item, name, key) {
  const protocol = (item.exclude ? 'ex' : 'in') + 'cludeFilter://';
  name = name ? name + (key ? '.' : ':') : '';
  key = key ? key + ':' : '';
  return protocol + name + key + item.value;
}

/**
 * 规范化 URL 路径：为缺少路径部分的 host 自动补 `**&#47;` 或 `**&#47;**`，并处理协议前缀的 `^` 标记。
 *
 * - 已以 `//` 或 `^//` 开头：原样返回（无需补路径）；
 * - 首个分隔符为 `/`：在协议前缀后补 `**&#47;`；
 * - 首个分隔符为 `?` 或 `.`：补 `**&#47;**`，并视情况补 `^`（表示从协议开头匹配）。
 *
 * @param {string} url - 待格式化的 URL 模式。
 * @returns {string} 格式化后的 URL 模式。
 */
function formatPath(url) {
  if (/^\^?\/\//.test(url)) {
    return url;
  }
  return url.replace(/^(\^?(?:https?:\/\/|wss?:\/\/)?)([/?.])/, function(_, prefix, flag) {
    return flag === '/' ? prefix + '**/' : (prefix[0] === '^' ? prefix : '^' + prefix) + '**/**' + flag;
  });
}

/**
 * 将单个 url 模式项转换为统一的 `{ value, exclude }` 结构。
 *
 * - 以 `?` 开头：前缀 `^**&#47;**`（查询串匹配）；
 * - 形如 `/.../flags` 的正则、或以 `//` 开头（协议）：直接返回 {@link formatPath} 的结果；
 * - 其余情况（单个 `/` 开头且非正则）：前缀 `**`。
 *
 * @param {{ value: string, exclude?: boolean }} item - url 模式项。
 * @returns {{ value: string, exclude: boolean|undefined }} 规范化后的模式项。
 */
function formatUrlPattern(item) {
  const value = item.value;
  let prefix;
  if (value[0] === '?') {
    prefix = '^**/**';
  } else {
    const isRegExp = REG_EXP_RE.test(value);
    if (isRegExp || value[0] !== '/' || value[1] === '/') {
      return { value: isRegExp ? value : formatPath(value), exclude: item.exclude };
    }
  }
  return { value: (prefix || '**') + value, exclude: item.exclude };
}

/**
 * 判断字符串是否为过滤器协议串（`includeFilter://` 或 `excludeFilter://` 开头）。
 *
 * @param {string} str - 待判断的字符串。
 * @returns {boolean} 是过滤器串返回 true。
 */
function isFilter(str) {
  return /^(?:in|ex)cludeFilter:\/\//.test(str);
}

/**
 * 将 RegExp 转换为模式字符串，并把其中的空格转义为 `\s`。
 *
 * 若空格前已有奇数个反斜杠，会先补一个反斜杠，避免转义歧义。
 * 非 RegExp 输入返回 `undefined`，由调用方通过 `|| item` / `|| String(value)` 兜底。
 *
 * @param {*} item - 任意值。
 * @returns {string|undefined} 转换后的字符串；非 RegExp 时返回 undefined。
 */
function regexpToString(item) {
  if (item instanceof RegExp) {
    return item.toString().replace(/(\\*) /g, function(_, slash) {
      if (slash.length % 2) {
        slash += '\\';
      }
      return slash + '\\s';
    });
  }
}

/**
 * 判断是否为不含任何空白字符的非空字符串。
 *
 * @param {*} str - 待判断的值。
 * @returns {boolean} 满足条件返回 true。
 */
function noSpace(str) {
  return str && typeof str === 'string' && !/\s/.test(str);
}

/**
 * 将任意值尽量安全地序列化为字符串。
 *
 * - `null` / `undefined` → `''`；
 * - 字符串原样返回；
 * - 其他值走 `JSON.stringify(str, null, 2)`（带缩进，便于内联阅读），
 *   遇到循环引用等序列化失败、或结果为 `undefined`（如 function、symbol）时统一降级为 `''`。
 *
 * @param {*} str - 待序列化的值。
 * @returns {string} 序列化后的字符串；无法序列化时为 `''`。
 */
function toString(str) {
  if (str != null) {
    if (typeof str === 'string') {
      return str;
    }
    try {
      return JSON.stringify(str, null, 2) || '';
    } catch (e) {}
  }
  return '';
}

/**
 * 把普通关键字转义为正则字符串。
 *
 * 特殊字符（`| / \ { } ( ) [ ] ^ $ + ? * .`）会被转义，最终形如 `/keyword/`；
 * `ignore` 为 true 时追加 `i` 标志。
 *
 * @param {string} keyword - 原始关键字。
 * @param {boolean} [ignore] - 是否忽略大小写。
 * @returns {string} 形如 `/keyword/i` 的正则字符串。
 * @throws {Error} 当 keyword 为空时抛出。
 */
export function keywordToRegexString(keyword, ignore) {
  if (!keyword) {
    throw new Error('keyword is required');
  }
  keyword = keyword.replace(/[|/\\{}()[\]^$+?*.]/g, '\\$&');
  return '/' + keyword + '/' + (ignore ? 'i' : '');
}

/**
 * Create a pattern string from a list of pattern items.
 *
 * `list` 支持以下三种形态（与文末附带的 JSON Schema 一致）：
 *   1. string —— 不含空白字符的字符串项；
 *   2. { name?: string, key?: string, value: string|boolean|number, exclude?: boolean }
 *      —— 单个命名项：
 *        · `name` 可选，缺省或空串时按 `url` 处理，且必须落在 `PATTERN_FIELDS` 中；
 *        · `key` 可选，用于请求头/响应头类字段；
 *        · `value` 必填，为不含空白字符的非空字符串、布尔值或数字；
 *        · `exclude` 可选，布尔值，仅对 `url` 分支生效：为 true 时该项作为排除模式，
 *          即使尚无 url 主模式也追加为普通模式项（对应函数体 `if (urlPattern || item.exclude)`）。
 *   3. Array<string | 上述对象> —— 由字符串项与命名项混排组成的数组。
 *
 * 处理规则：
 *   - 字符串项：若尚无 url 主模式，且不是 `includeFilter://` / `excludeFilter://`
 *     这类过滤器串，则作为 url 主模式；否则直接追加为普通模式项；
 *   - 对象项：`name` 为空时归一化为 `url`；不在 `PATTERN_FIELDS` 内、`value` 为
 *     null/undefined、或 `value` 含空白字符的项会被忽略（静默跳过）；
 *   - `name` 别名归一化后交给 `createFilter` 生成模式，并按 `result` 去重：
 *       · `m` / `method`                       → `m`
 *       · `b` / `body` / `reqBody`             → `b`
 *       · `s` / `statusCode` / `status`        → `s`
 *       · `reqH` / `reqHeader` / `reqHeaders`  → `reqH`（需 `key`，经 `getHeaderKey` 取值）
 *       · `resH` / `resHeader` / `resHeaders`  → `resH`（需 `key`，经 `getHeaderKey` 取值）
 *       · `url`                                → 经 `formatUrlPattern` 处理；若已有 url 主模式
 *                                                或该项 `exclude` 为 true，作为普通模式追加，
 *                                                否则作为 url 主模式；
 *   - 结尾若存在 url 主模式或已有模式项，把 url 主模式（缺省为 `*`）放到最前面，
 *     即结果至少包含一个 url 主模式。
 *
 * @param {Array|Object|string} list - 模式项集合：可为单个字符串、单个
 *   {name, key, value, exclude} 对象，或由上述项组成的数组。
 * @returns {string} 以空格连接的模式字符串；`list` 为空或去空后长度为 0 时返回空字符串；
 *   否则以空格分隔、首项为 url 主模式（无显式 url 时为 `*`）。
 *
 * @example
 * createPattern('');
 * // => ''
 *
 * createPattern([]);
 * // => ''
 *
 * // 仅含非 url 模式时，自动补 url 主模式 '*'
 * createPattern({ name: 'm', value: 'GET' });
 * // '* includeFilter://m:GET'
 *
 * // exclude: true 时，即使没有 url 主模式也作为普通模式追加
 * createPattern({ name: 'url', value: 'a.com' });
 * // => 'a.com'
 *
 * createPattern([{ name: 'url', value: /a\.com/i }, { name: 'm', value: 'GET', exclude: true }]);
 * // => '/a\.com/i excludeFilter://m:GET'
 *
 * createPattern([{ name: 'url', value: /a\.com/i, exclude: true }, { name: 'm', value: 'GET' }]);
 * // => '* excludeFilter:///a\.com/i includeFilter://m:GET'
 *
 * @see 下方 JSON Schema 描述了 `list` 允许的结构：
 * {
 *   "$schema": "https://json-schema.org/draft/2020-12/schema",
 *   "$defs": {
 *     "noSpaceString": {
 *       "type": "string",
 *       "pattern": "^\\S+$"
 *     },
 *     "nameEnum": {
 *       "type": "string",
 *       "enum": [
 *         "", "url",
 *         "m", "method",
 *         "reqH", "reqHeader", "reqHeaders",
 *         "b", "body", "reqBody",
 *         "s", "statusCode", "status",
 *         "resH", "resHeader", "resHeaders"
 *       ]
 *     }
 *   },
 *   "oneOf": [
 *     { "$ref": "#/$defs/noSpaceString" },
 *     {
 *       "type": "object",
 *       "properties": {
 *         "name": {
 *           "$ref": "#/$defs/nameEnum",
 *           "default": "url",
 *           "description": "可选。缺省或为空字符串时，业务上默认视为 url；JSON Schema 的 default 仅为注解，不会自动填充。"
 *         },
 *         "key": {
 *           "$ref": "#/$defs/noSpaceString",
 *           "description": "可选；若出现，必须是不含空白字符的非空字符串。"
 *         },
 *         "value": {
 *           "description": "必填；为不含空白字符的非空字符串、布尔值或数字。",
 *           "oneOf": [
 *             { "$ref": "#/$defs/noSpaceString" },
 *             { "type": "boolean" },
 *             { "type": "number" }
 *           ]
 *         },
 *         "exclude": {
 *           "type": "boolean",
 *           "description": "可选。为 true 时该项作为排除模式，启用 excludeFilter 功能"
 *         }
 *       },
 *       "required": ["value"],
 *       "additionalProperties": false
 *     }
 *   ]
 * }
 */
export function createPattern(list) {
  if (!list) {
    return '';
  }
  if (!Array.isArray(list)) {
    list = [list];
  }
  const len = list.length;
  if (!len) {
    return '';
  }
  const result = [];
  let urlPattern;
  let key;
  const push = function(p) {
    if (result.indexOf(p) === -1) {
      result.push(p);
    }
  };
  const add = function(item, name, key) {
    push(createFilter(item, name, key));
  };
  list.forEach(function(item) {
    if (!item) {
      return;
    }
    item = regexpToString(item) || item;
    if (noSpace(item)) {
      if (urlPattern || isFilter(item)) {
        push(item);
      } else {
        urlPattern = item;
      }
      return;
    }
    const name = item.name || 'url';
    if (PATTERN_FIELDS.indexOf(name) === -1) {
      return;
    }
    let value = item.value;
    if (value == null) {
      return;
    }
    value = regexpToString(value) || String(value);
    if (!noSpace(value)) {
      return;
    }
    item.value = value;
    switch(name) {
    case 'keyword':
    case 'url':
      if (name === 'keyword') {
        value = keywordToRegexString(value, true);
        item.value = value;
      } else {
        item = formatUrlPattern(item);
      }
      if (urlPattern || item.exclude) {
        add(item);
      } else if (isFilter(value)) {
        push(value);
      } else {
        urlPattern = value;
      }
      return;
    case 'm':
    case 'method':
      return add(item, 'm');
    case 'reqH':
    case 'reqHeader':
    case 'reqHeaders':
      key = getHeaderKey(item.key, name);
      return add(item, 'reqH', key);
    case 'b':
    case 'body':
    case 'reqBody':
      return add(item, 'b');
    case 's':
    case 'statusCode':
    case 'status':
      return add(item, 's');
    case 'resH':
    case 'resHeader':
    case 'resHeaders':
      key = getHeaderKey(item.key, name);
      return add(item, 'resH', key);
    }
  });
  if (urlPattern || result.length) {
    result.unshift(urlPattern || '*');
  }
  return result.join(' ');
}

/**
 * 为远程加载协议生成 key 与对应的内联 value。
 *
 * 处理流程：
 *   1. 先用 {@link toString} 把 value 序列化为字符串（对象转带缩进的 JSON）；
 *   2. 仅当 `name` 存在、`value` 非空且含空白字符、且 `name` 不在
 *      {@link REMOTE_LOAD_PROTOS} 中也非 `'ua'` 时才抛错——因为这类“普通”协议值
 *      不能含空格；而允许列表内的协议值会被 {@link getInlineValue} 包裹进代码块，可含空格；
 *   3. 用 {@link getRandomKey} 生成 key，再通过 {@link getInlineValue} 生成内联代码块。
 *
 * @param {*} value - 需要内联的内容，任意可序列化值。
 * @param {string} name - 远程加载协议名。
 * @returns {[string, string]} 第一项为随机 key，第二项为包装后的内联 value。
 * @throws {Error} 当 name 不在允许列表内、且 value 非空并含空白字符时抛出。
 */
export function createKeyValue(value, name) {
  value = toString(value);
  if (name && value && !noSpace(value) && REMOTE_LOAD_PROTOS.indexOf(name) === -1 && name !== 'ua') {
    throw new Error(name + ' values cannot contain spaces');
  }
  const key = getRandomKey(name);
  return [key, getInlineValue(value, key)];
}

/**
 * 将 patternList 与 operationList 组合成最终的 Whistle 规则文本。
 *
 * - patternList 交给 {@link createPattern} 生成匹配串；
 * - operationList 逐项处理：
 *     · 字符串项（如 `host://1.2.3.4:8080`、`resCors://*`、`delete://reqHeaders.token`）
 *       原样作为操作；
 *     · 对象项 `{ name, value }` 交给 {@link createKeyValue} 生成随机 key 与内联值块，
 *       操作串为 `name://key`，内联值块附在规则下方。
 *
 * 输出形如：
 * ```
 * pattern op1 op2 reqBody://reqBody_xxx
 *
 * ```` reqBody_xxx
 * {...}
 * ````
 * ```
 *
 * @param {Array|Object|string} patternList - 匹配项集合，见 {@link createPattern}。
 * @param {Array} operationList - 操作项数组，元素为字符串或 `{ name, value }` 对象。
 * @returns {string} 完整的 Whistle 规则文本；无任何内容时返回空字符串。
 */
export function createRule(patternList, operationList) {
  const pattern = createPattern(patternList);
  const ops = [];
  const inlineBlocks = [];
  (Array.isArray(operationList) ? operationList : (operationList ? [operationList] : [])).forEach((op) => {
    if (op == null) return;
    if (typeof op === 'string') {
      if (op) ops.push(op);
      return;
    }
    if (typeof op !== 'object' || !op.name) {
      throw new Error('operation must be a string or an object with a name field');
    }
    const [key, inlineValue] = createKeyValue(op.value, op.name);
    ops.push(op.name + '://' + key);
    inlineBlocks.push(inlineValue);
  });
  const lines = [];
  if (pattern) {
    lines.push([pattern].concat(ops).join(' '));
  } else if (ops.length) {
    lines.push(ops.join(' '));
  }
  if (inlineBlocks.length) {
    lines.push('');
    lines.push(inlineBlocks.join('\n\n'));
  }
  return lines.join('\n');
}

// ---- CLI：从 stdin 读取 { patternList, operationList } JSON，输出规则文本 ----
import { pathToFileURL } from 'url';

function isEntryPoint() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isEntryPoint()) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => (input += chunk));
  process.stdin.on('end', () => {
    try {
      const data = JSON.parse(input);
      process.stdout.write(createRule(data.patternList, data.operationList));
    } catch (e) {
      console.error('ERR: ' + e.message);
      process.exitCode = 1;
    }
  });
}
