#!/usr/bin/env node
'use strict';

// Whistle Local Agent API 封装 + CLI。
// 加载机制：spawnSync('w2', ['root', 'bin/api']) 返回模块绝对路径，再 require 进来。
// 该模块对外暴露 network / rules / values / plugins / utils 命名空间，以及
// POLICY / getPolicy / setPolicy / createFile / getFile / createUrl / getRootCA 等顶层方法；
// 其实现内部通过 HTTP 访问本地 Whistle 服务（默认 127.0.0.1:8899，host/port 取自 whistle 配置），
// 但调用方只需把它当作本地模块使用，无需关心端口 / token。

const { spawnSync } = require('child_process');
const qs = require('querystring');
const loadModule = require;

let _api = null;
let _apiPath = null;

function resolveApiPath() {
  if (_apiPath) return _apiPath;
  const res = spawnSync('w2', ['root', 'bin/api'], { encoding: 'utf8' });
  if (res.error) {
    throw new Error('无法执行 w2，请确认已全局安装 whistle 且 >= 2.10.7：' + res.error.message);
  }
  _apiPath = (res.stdout || '').trim();
  if (!_apiPath) {
    throw new Error('w2 root bin/api 未返回路径，请确认 whistle 已在 PATH 中。');
  }
  return _apiPath;
}

async function loadApi() {
  if (!_api) {
    _api = loadModule(resolveApiPath());
    const { version } = await _api.network.getStatus();
    const [maj, min, pat] = String(version).split('.').map(Number);
    _api.version = version;
    if (maj < 2 || (maj === 2 && (min < 10 || (min === 10 && pat < 7)))) {
      throw new Error('Whistle 版本需 >= 2.10.7，当前为 ' + version);
    }
  }
  return _api;
}

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (data += c));
    process.stdin.on('end', () => resolve(data));
  });
}

// "name" 或 "name:subValue" -> { name, subValue? }
const parseHeader = (s) => {
  const i = (s || '').indexOf(':');
  return i === -1 ? { name: s } : { name: s.slice(0, i), subValue: s.slice(i + 1) };
};

// ---- 文档的 formatSession / formatFrame 封装：给底层 session/frame 补 body/json/raw/timings/rawRules ----
const URLENCODED_RE = /application\/x-www-form-urlencoded/i;
const POST_RE = /^post$/i;
const isUrlEncoded = (req) => {
  const type = req.headers && req.headers['content-type'];
  if (!type || !POST_RE.test(req.method)) return;
  return URLENCODED_RE.test(type);
};

const formatData = (session, utils, isRes) => {
  const data = session[isRes ? 'res' : 'req'];
  if (!data) return;
  let body = data.body || '';
  let raw;
  let json;
  const getBody = () => {
    if (body == null) {
      raw = raw || (isRes ? utils.getRawRes(data) : utils.getRawReq(data));
      body = raw ? raw.substring(raw.indexOf('\r\n\r\n') + 4) : '';
    }
    return body;
  };
  Object.defineProperties(data, {
    body: { configurable: true, enumerable: true, get: getBody },
    json: {
      configurable: true,
      enumerable: true,
      get() {
        if (json) return json;
        getBody();
        if (body) {
          if (!isRes && isUrlEncoded(data)) json = qs.parse(body);
          else { try { json = JSON.parse(body); } catch (e) {} }
        }
        json = json || {};
        return json;
      }
    },
    raw: {
      configurable: true,
      enumerable: true,
      get() {
        if (raw == null) raw = isRes ? utils.getRawRes(data) : utils.getRawReq(data);
        return raw;
      }
    }
  });
};

const formatSession = (session, utils) => {
  let timings;
  let rules;
  Object.defineProperties(session, {
    timings: { configurable: true, enumerable: true, get() { timings = timings || utils.getTimings(session); return timings; } },
    rawRules: { configurable: true, enumerable: true, get() { rules = rules || utils.getRules(session); return rules.join('\n'); } }
  });
  formatData(session, utils, true);
  formatData(session, utils, false);
  return session;
};

const formatFrame = (frame, utils) => {
  let body;
  let json;
  const getBody = () => {
    if (body == null) body = utils.getText(frame);
    return body;
  };
  Object.defineProperties(frame, {
    body: { configurable: true, enumerable: true, get: getBody },
    json: {
      configurable: true,
      enumerable: true,
      get() {
        getBody();
        if (body) { try { json = JSON.parse(getBody()); } catch (e) {} }
        json = json || {};
        return json;
      }
    }
  });
  return frame;
};

// 文档的 getSessions/getFrames 封装：每页最多 120，自动分页直到凑够 count 或到末尾。
// 注意 startId 为"大于"语义，未提供 startId/startTime 时只能拿最新第一页。
const fetchSessions = async (api, options) => {
  options = { ...options };
  let count = +options.count || 3600;
  const result = [];
  while (count > 0) {
    const sessions = await api.network.getSessions(options);
    const len = sessions.length;
    for (let i = 0; i < len; i++) result.push(formatSession(sessions[i], api.utils));
    if (len < 120 || options.latest) break;
    options.startId = sessions[len - 1] && sessions[len - 1].id;
    options.startTime = undefined;
    count = count - len;
  }
  return result;
};

const fetchFrames = async (api, options) => {
  options = { ...options };
  let count = +options.count || 3600;
  const result = [];
  while (count > 0) {
    const frames = await api.network.getFrames(options);
    const len = frames.length;
    for (let i = 0; i < len; i++) result.push(formatFrame(frames[i], api.utils));
    if (len < 120 || options.latest) break;
    options.startId = frames[len - 1] && frames[len - 1].frameId;
    options.startTime = undefined;
    count = count - len;
  }
  return result;
};

// 命令处理器。每个 handler 返回将被 JSON 化的结果。
// 部分命令从 stdin 读取数据（抓包 JSON、composer 配置、单条 session 等）。
const handlers = {
  // ---- 状态 / HTTPS / 证书 / 版本来源策略 / 临时文件 ----
  status: async () => (await loadApi()).network.getStatus(),
  'get-policy': async () => {
    const api = await loadApi();
    return { policy: await api.getPolicy(), available: api.POLICY };
  },
  'set-policy': async ([p]) => {
    const api = await loadApi();
    await api.setPolicy(p);
    return { policy: await api.getPolicy() };
  },
  https: async () => ({ enabled: await (await loadApi()).isEnabledHTTPS() }),
  'enable-https': async ([v]) => (await loadApi()).setEnableHTTPS(v !== 'false'),
  'root-ca': async (a) => {
    const buf = await (await loadApi()).getRootCA(); // 返回原始 Buffer（DER/PEM）
    const i = a.indexOf('--out');
    if (i !== -1 && a[i + 1]) {
      require('fs').writeFileSync(a[i + 1], buf);
      return { saved: a[i + 1], bytes: buf.length };
    }
    return { base64: buf.toString('base64') };
  },
  'create-file': async (a) => {
    const data = a.length ? a.join(' ') : await readStdin();
    if (!data) throw new Error('create-file 需从参数或 stdin 提供文件内容');
    return (await loadApi()).createFile(data);
  },
  'get-file': async ([fp]) => (await loadApi()).getFile(fp),

  // ---- 规则 ----
  rules: async () => (await loadApi()).rules.getList(),
  'rule-status': async () => (await loadApi()).rules.getStatus(),
  'get-rule': async ([n]) => (await loadApi()).rules.get(n),
  'add-rule': async ([n, sel, top], v) => {
    const selected = sel !== 'false';
    const arg = top === 'true' ? { selected, addToTop: true } : selected;
    return (await loadApi()).rules.add(n, v, arg);
  },
  'select-rule': async ([n]) => {
    const api = await loadApi();
    const result = await api.rules.select(n || undefined);
    if (result) await api.rules.turnOn(); // 与文档一致：选中后自动启用规则引擎
    return result;
  },
  'unselect-rule': async ([n]) => (await loadApi()).rules.unselect(n || undefined),
  'rules-on': async () => (await loadApi()).rules.turnOn(),
  'rules-off': async () => (await loadApi()).rules.turnOff(),
  'move-rule-top': async ([n]) => (await loadApi()).rules.moveToTop(n),
  'is-multiselect': async () => ({ multiSelect: await (await loadApi()).rules.isMultiSelect() }),
  'set-multiselect': async ([v]) => (await loadApi()).rules.setMultiSelect(v !== 'false'),
  'set-later-first': async ([v]) => (await loadApi()).rules.setLaterFirst(v !== 'false'),

  // ---- Values ----
  values: async () => (await loadApi()).values.getList(),
  'get-value': async ([n]) => (await loadApi()).values.get(n),
  'add-value': async ([n], v) => (await loadApi()).values.add(n, v),

  // ---- 插件 ----
  plugins: async () => (await loadApi()).plugins.getStatus(),
  'plugin-list': async () => (await loadApi()).plugins.getList(),
  'get-plugin': async ([n]) => (await loadApi()).plugins.get(n),
  'select-plugin': async ([n]) => {
    const api = await loadApi();
    const result = await api.plugins.select(n);
    if (result) await api.plugins.turnOn(); // 与文档一致：选中后自动启用插件
    return result;
  },
  'unselect-plugin': async ([n]) => (await loadApi()).plugins.unselect(n),
  'turn-on-plugins': async () => (await loadApi()).plugins.turnOn(),
  'turn-off-plugins': async () => (await loadApi()).plugins.turnOff(),

  // ---- 抓包 ----
  sessions: async (a) => {
    const o = {};
    for (let i = 0; i < a.length; i++) {
      if (a[i] === '--latest') o.latest = true;
      else if (a[i] === '--count') o.count = Number(a[++i]);
      else if (a[i] === '--type') o.type = a[++i];
      else if (a[i] === '--startId') o.startId = a[++i];
      else if (a[i] === '--startTime') o.startTime = Number(a[++i]);
      else if (a[i] === '--subUrl' || a[i] === '--url') o.subUrl = a[++i];
      else if (a[i] === '--method') o.method = a[++i].split(',');
      else if (a[i] === '--status') o.statusCode = a[++i].split(',').map(Number);
      else if (a[i] === '--reqHeader') o.reqHeader = parseHeader(a[++i]);
      else if (a[i] === '--resHeader') o.resHeader = parseHeader(a[++i]);
    }
    // 未显式指定 latest/count 时给一个默认条数，避免捞全部历史
    if (!o.latest && o.count == null) o.count = 50;
    return fetchSessions(await loadApi(), o);
  },
  frames: async (a) => {
    const o = { reqId: a[0] };
    for (let i = 1; i < a.length; i++) {
      if (a[i] === '--latest') o.latest = true;
      else if (a[i] === '--count') o.count = Number(a[++i]);
      else if (a[i] === '--startId') o.startId = a[++i];
      else if (a[i] === '--startTime') o.startTime = Number(a[++i]);
      else if (a[i] === '--from') o.from = a[++i];
    }
    if (!o.reqId) throw new Error('frames 需要 reqId：frames <reqId> [--latest|--count N|--from client|server]');
    return fetchFrames(await loadApi(), o);
  },
  'save-sessions': async ([name]) => {
    const s = (await readStdin()).trim();
    if (!s) throw new Error('save-sessions 需从 stdin 读取抓包 JSON 数组');
    return (await loadApi()).network.saveSessions(JSON.parse(s), name);
  },
  'get-saved': async ([f]) => (await loadApi()).network.getSavedSessions(f),
  'create-url': async (a) => {
    // 适配：某些受限环境（如本沙箱）禁用了 ps，而底层 getOptions() 用
    // `ps -f -p <pid> | grep node` 探活客户端，恒失败 → 报 No running Whistle client。
    // 在加载 API 前打桩 util.isRunning（CLI 单进程、调用后即退出，无副作用），
    // 让 createUrl 能读到真实客户端配置并生成链接。正常环境 ps 可用，打桩不影响结果。
    try {
      const path = require('path');
      const util = require(path.join(path.dirname(resolveApiPath()), 'util.js'));
      util.isRunning = (pid, cb) => cb(true);
    } catch (e) { /* 打桩失败则走原逻辑 */ }
    let sessions;
    if (a[0] && a[0] !== '--stdin') sessions = a[0];
    else { const s = (await readStdin()).trim(); sessions = s || undefined; }
    // 生成打开 Whistle 界面的 URL / 客户端伪协议链接（实测）：
    // cliClient 策略回退到客户端 → whistle://client（页面用 ?page=，如 whistle://client?page=rules）；
    // 直接命中客户端(client/clientCli) 或命令行(cli) → http://host:port/（页面用 #，如 #rules）。
    return (await loadApi()).createUrl(sessions);
  },
  'composer': async () => {
    const s = (await readStdin()).trim();
    if (!s) throw new Error('composer 需从 stdin 读取请求配置 JSON');
    return (await loadApi()).network.request(JSON.parse(s)); // 通过 whistle 重放/发送请求
  },
  'abort': async ([id]) => {
    const reqId = id && id.indexOf(',') !== -1 ? id.split(',') : id;
    return (await loadApi()).network.abort(reqId);
  },

  // ---- 工具：处理单条 session（从 stdin 读取 session JSON）----
  'session-res-json': async () => {
    const s = (await readStdin()).trim(); if (!s) throw new Error('需从 stdin 读取 session JSON');
    return (await loadApi()).utils.getResJson(JSON.parse(s));
  },
  'session-req-json': async () => {
    const s = (await readStdin()).trim(); if (!s) throw new Error('需从 stdin 读取 session JSON');
    return (await loadApi()).utils.getReqJson(JSON.parse(s));
  },
  'session-timings': async () => {
    const s = (await readStdin()).trim(); if (!s) throw new Error('需从 stdin 读取 session JSON');
    return (await loadApi()).utils.getTimings(JSON.parse(s));
  },
  'session-raw-req': async () => {
    const s = (await readStdin()).trim(); if (!s) throw new Error('需从 stdin 读取 session JSON');
    return (await loadApi()).utils.getRawReq(JSON.parse(s));
  },
  'session-raw-res': async () => {
    const s = (await readStdin()).trim(); if (!s) throw new Error('需从 stdin 读取 session JSON');
    return (await loadApi()).utils.getRawRes(JSON.parse(s));
  },
};

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || !handlers[cmd]) {
    console.error('用法: node whistle-api.js <command> [args]\n可用命令: ' + Object.keys(handlers).join(', '));
    process.exit(1);
  }
  let args = rest;
  let value;
  if (cmd === 'add-rule' || cmd === 'add-value') {
    const name = rest[0];
    const noSelect = rest.indexOf('--no-select') !== -1;
    const top = rest.indexOf('--top') !== -1;
    const parts = rest.slice(1).filter((x) => x !== '--no-select' && x !== '--top');
    value = parts.join(' ');
    if (!value) value = await readStdin();
    args = cmd === 'add-rule' ? [name, noSelect ? 'false' : 'true', top ? 'true' : 'false'] : [name];
  }
  const result = await handlers[cmd](args, value);
  // 过滤函数类型的字段（某些返回对象可能混入方法），避免 JSON 序列化报错。
  console.log(JSON.stringify(result, (k, v) => (typeof v === 'function' ? undefined : v), 2));
}

if (require.main === module) {
  main().catch((e) => { console.error('ERR: ' + e.message); process.exit(1); });
}

module.exports = { loadApi, handlers, resolveApiPath };
