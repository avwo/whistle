var http = require('http');
var extend = require('extend');
var fs = require('fs');
var STATUS_CODES = require('http').STATUS_CODES || {};
var path = require('path');
var use = require('./use');
var util = require('./util');
var unzip = require('../lib/util/zlib').unzip;
var common = require('../lib/util/common');

var getConfig = use.getConfig;
var getReqOpts = use.getReqOpts;
var isUtf8 = common.isUtf8;
var getHttpMeta = common.getHttpMeta;
var isString = common.isString;
var toString = common.toString;
var noSpace = common.noSpace;
var getSavedFilename = common.getSavedFilename;
var getSavedFileItem = common.getSavedFileItem;
var TABS = ['network', 'rules', 'values', 'plugins'];
var policyFile = path.join(common.getHomedir(), '.whistle_api_policy');
var CLIENT_SETTINGS_FILE = path.join(common.getHomedir(), '.whistle_client_settings');
/**
 * 版本来源策略的合法取值列表。
 *
 * - 'cliClient'：命令行版本优先，客户端版本兜底
 * - 'clientCli'：客户端版本优先，命令行版本兜底
 * - 'cli'      ：只使用命令行版本
 * - 'client'   ：只使用客户端版本
 *
 * @type {ReadonlyArray<string>}
 */
var POLICY = ['cliClient', 'cli', 'clientCli', 'client'];

/**
 * 当前生效的版本来源策略，默认取 POLICY 的第一项（'cliClient'）。
 * 可通过 setPolicy() 修改，通过 getPolicy() 读取。
 *
 * @type {string}
 */
var policy = formatPolicy(common.readFileTextSync(policyFile));

function formatPolicy(p) {
  return POLICY.indexOf(p) === -1 ? POLICY[0] : p;
}

exports.POLICY = POLICY;

/**
 * 设置版本来源策略。
 *
 * 若传入的值不在 POLICY 中，则回退为默认策略 POLICY[0]（'cliClient'）。
 *
 * @param {string} p - The policy to set.
 *   支持的策略值包括 'cliClient'、'cli'、'clientCli'、'client'：
 *   - 'cliClient'：命令行版本优先，客户端版本兜底
 *   - 'cli'      ：只使用命令行版本
 *   - 'clientCli'：客户端版本优先，命令行版本兜底
 *   - 'client'   ：只使用客户端版本
 * @returns {void}
 */
exports.setPolicy = function (p) {
  policy = formatPolicy(p);
  try {
    fs.writeFileSync(policyFile, policy);
  } catch (e) {}
};

/**
 * 获取当前生效的版本来源策略。
 *
 * @returns {string} 当前策略值，取值见 POLICY。
 */
exports.getPolicy = function() {
  return policy;
};

function getOptions() {
  return new Promise((resolve, reject) => {
    var index = POLICY.indexOf(policy);
    var isClient = index > 1;
    var setClient = function(conf, client) {
      return extend({}, conf.options, { isClient: client });
    };
    getConfig(isClient, function(e, conf) {
      if (e) {
        if (index % 2) {
          return reject(e);
        }
        return getConfig(!isClient, function(err, config) {
          if (err) {
            return reject(err);
          }
          resolve(setClient(config, !isClient));
        });
      }
      return resolve(setClient(conf, isClient));
    });
  });
}

async function request(options) {
  if (isString(options)) {
    options = { url: options };
  }
  var opts = await getOptions();
  var data = options.data;
  var isJson = data && typeof data === 'object' && !Buffer.isBuffer(data);
  var reqOpts = getReqOpts(opts, options.url, isJson || options.isJson);
  reqOpts.method = options.method || (data ? 'POST' : 'GET');
  if (options.headers) {
    extend(reqOpts.headers, options.headers);
  }
  return new Promise((resolve, reject) => {
    var req = http.request(reqOpts, function(res) {
      res.on('error', reject);
      util.getBody(res, function(err, body) {
        if (err) {
          return reject(err);
        }
        resolve(body);
      }, options.type === 'raw');
    });
    req.on('error', reject);
    req.end(isJson ? JSON.stringify(data) : data);
  });
}

function createFile(data) {
  if (Buffer.isBuffer(data)) {
    data = { base64: data.toString('base64') };
  } else {
    data = { value: toString(data) };
  }
  return request({ url: 'temp/create', data: data }).then(function(data) {
    return data.filepath;
  });
}

/**
 * 生成访问 Whistle 抓包界面的 URL，用 Chrome 或系统自带浏览器打开即可查看抓包数据
 *
 * 入参可选，支持传入以下来源：
 * - 抓包数据
 * - 本地文件目录
 * - 临时文件目录
 * - 远程 URL
 *
 * 不传参时，返回默认的 Whistle 抓包界面 URL。
 *
 * @param sessions 可选。抓包数据、本地文件目录、临时文件目录或远程 URL、或 `network`、`rules`、`values`、`plugins` 打开对应的页面；
 *               不传时返回默认的 Whistle 抓包界面 URL
 * @param isSettings 可选。传入数据时，设为 true 可将数据作为界面设置导入
 * @returns 访问 Whistle 抓包界面的 URL
 */
exports.createUrl = async function(sessions, isSettings) {
  var options = await getOptions();
  var url = options.isClient ? 'whistle://client'
    : 'http://' + (options.host || '127.0.0.1') + ':' + (options.port || 8899) + '/';
  if (!sessions) {
    return url;
  }
  if (TABS.includes(sessions)) {
    return url + (options.isClient ? '?page=' : '#') + sessions;
  }
  var tempFile = common.getTempFile(sessions);
  if (!tempFile) {
    if (/^[\da-f]{64}$/.test(sessions)) {
      tempFile = sessions;
    } else {
      tempFile = (await createFile(sessions)).substring(5);
    }
  }
  if (isSettings) {
    tempFile = 'settings:' + tempFile;
  }
  return url + '?dataUrl=' + encodeURIComponent(tempFile);
};

exports.getRootCA = async function() {
  return request({ url: 'rootca', type: 'raw' });
};

exports.isEnabledHTTPS = exports.isEnabledHttps = function() {
  return request({ url: 'is-enabled-https' }).then(function(data) {
    return data.enabled;
  });
};

exports.setEnableHTTPS = exports.setEnableHttps = async function (enabled) {
  await request({ url: 'intercept-https-connects', data: 'interceptHttpsConnects=' + (enabled ? 1 : 0) });
};

exports.getClientSettings = function() {
  return new Promise(function(resolve, reject) {
    common.readJson(CLIENT_SETTINGS_FILE, function(err, data) {
      if (err) {
        reject(err);
      } else {
        resolve(data);
      }
    });
  });
};

exports.createFile = createFile;

exports.getFile = function(filepath) {
  return request('temp/get?filename=' + encodeURIComponent(filepath))
  .then(getValue);
};

exports.network = {
  /**
   * @async 获取 whistle 相关配置信息
   * @returns {Object} 包含存储目录名称、应用名称和版本号的对象
   * @property {boolean} client - 是否为客户端
   * @property {string} storage - 自定义的存储目录名称
   * @property {string} name - 应用名称，固定为 'whistle'
   * @property {string} version - 当前安装的 whistle 版本号
   * @example
   * // 返回值示例
   * {
   *   storage: '',
   *   name: 'whistle',
   *   version: '2.10.7'
   * }
   */
  getStatus: function() {
    return request('status');
  },
  /**
   * @async 获取抓包数据
   * @description
   * 用于按条件检索 HTTP/WebSocket 等协议的抓包记录。支持基于游标、时间、资源类型、URL 关键词、请求方法、状态码以及请求/响应头的组合筛选。
   *
   * **过滤逻辑**：
   * - 所有非空条件均以 **AND** 关系叠加（即需同时满足）；
   * - 对于 `method` 和 `statusCode`，传入多个值时采用 **OR** 关系（匹配任一即可）；
   * - `latest` 优先级最高，一旦为 `true`，则 `startId` 和 `startTime` 均被忽略；
   * - 若同时提供 `startId` 与 `startTime`，系统将以其中对应位置更靠近最新数据的一端作为起始点（即取较新的起点）；
   * - `reqHeader` 和 `resHeader` 为对象类型，支持按请求头/响应头的字段名和值进行子串匹配。
   *
   * @param {Object} options - 配置对象
   * @param {boolean} [options.latest=false] - 是否仅获取最新的 N 条数据（N 由外部 `count` 参数指定，本接口入参不包含 `count`）。
   *                                           - `true`：直接返回最新的 N 条记录，忽略 `startId` 和 `startTime`；
   *                                           - `false`：配合 `startId` 或 `startTime` 进行增量拉取。
   * @param {string|number} [options.startId] - 游标 ID（通常为记录的自增主键或唯一序号）。
   *                                            获取记录 ID **大于**此值的增量数据。
   *                                            若同时提供 `startTime`，则取两者中更靠近最新数据的一个作为起始位置。
   * @param {number} [options.startTime] - 起始时间戳（Unix 毫秒级）。
   *                                       获取记录生成时间 **大于**此值的增量数据。
   *                                       若同时提供 `startId`，则取两者中更靠近最新数据的一个作为起始位置。
   * @param {string} [options.type] - 资源类型过滤，同抓包界面 Network 底部过滤栏选项（不区分大小写）。
   *                                  支持以下枚举值（传入其它字符串表示不过滤）：
   *                                  - `JSON`：JSON 请求/响应
   *                                  - `HTML`：HTML 文档
   *                                  - `CSS`：样式表
   *                                  - `JS`：JavaScript 脚本
   *                                  - `Font`：字体文件
   *                                  - `Img`：图片资源
   *                                  - `Media`：音视频媒体
   *                                  - `WS`：WebSocket 请求
   *                                  - `SSE`：Server-Sent Events 请求
   *                                  - `Tunnel`：隧道连接（如 WebSocket 升级）
   *                                  - `Wasm`：WebAssembly 模块
   *                                  - `Mock`：Mock 数据
   *                                  - `Rules`：匹配规则的请求
   *                                  - `Import`：导入的数据
   *                                  - `Composer`：通过 Composer 发送的请求
   *                                  - `Error`：错误请求（状态码 >= 400、captureError、中断的请求等请求）
   *                                  - `captureError`：解析 HTTPS 失败的 Tunnel 请求
   * @param {string} [options.subUrl] - URL 中包含该字符串的请求（不区分大小写）。
   *                                    例如 `"/api/user"` 将匹配所有包含该路径的 URL。
   * @param {string|string[]} [options.method] - HTTP 请求方法，支持多个（数组或逗号分隔字符串，如 `"GET,POST"`，不区分大小写）。
   *                                             匹配任一方法即满足条件。
   * @param {number|number[]} [options.statusCode] - HTTP 响应状态码，支持多个（数组或逗号分隔字符串，如 `"200,404"`）。
   *                                                 匹配任一状态码即满足条件。
   * @param {Object} [options.reqHeader] - 请求头过滤条件。
   * @param {string} options.reqHeader.name - 请求头字段名称（如 `X-Request-Id`,不区分大小写）。
   * @param {string} [options.reqHeader.subValue] - 可选，请求头字段值需要包含的子字符串（不区分大小写）。
   *                                                若不填，则表示仅要求存在该请求头字段（无论值为何）。
   * @param {Object} [options.resHeader] - 响应头过滤条件。
   * @param {string} options.resHeader.name - 响应头字段名称（如 `Content-Type`,不区分大小写）。
   * @param {string} [options.resHeader.subValue] - 可选，响应头字段值需要包含的子字符串（不区分大小写）。
   *                                                若不填，则表示仅要求存在该响应头字段（无论值为何）。
   *
   * @example
   * // 使用游标增量拉取（不限制类型）
   * getSessions({ startId: '1784905385300-003' });
   *
   * @example
   * // 直接获取最新数据（需外部指定 count）
   * getSessions({ latest: true });
   *
   * @example
   * // 组合过滤：查询状态码为 200 或 304 的 GET 请求，且 URL 包含 "/v1"，同时要求存在特定请求头
   * getSessions({
   *   subUrl: '/v1',
   *   method: 'GET',
   *   statusCode: [200, 304],
   *   reqHeader: { name: 'X-Token', subValue: 'abc' }
   * });
   */
  getSessions: function(options) {
    if (isString(options)) {
      options = { subUrl: options };
    }
    return request({ url: 'sessions', data: options || {} });
  },
  saveSessions: async function(sessions, name) {
    if (!Array.isArray(sessions) || !sessions.length) {
      return;
    }
    return request({ url: 'saved/save', data: {
      sessions: sessions,
      filename: isString(name) ? name.trim() : ''
    }}).then(function(data) {
      if (data.ec !== 0) {
        throw new Error(data.em || 'Failed to save sessions');
      }
      return data.filename;
    });
  },
  getSavedList: async function() {
    const result = await request({ url: 'saved/list' });
    return result.list;
  },
  getSavedSessions: function(item) {
    item = typeof item === 'string' ? getSavedFileItem(item) : item;
    if (!item) {
      throw new Error('Invalid filename');
    }
    return request({
      url: 'saved/sessions?filename=' + encodeURIComponent(item.filename) +
        '&count=' + item.count + '&time=' + item.time,
      type: 'raw'
    }).then(function(buf) {
      return new Promise(function(resolve, reject) {
        unzip('gzip', buf, function(err, data) {
          if (err) {
            return reject(err);
          }
          try {
            resolve(JSON.parse(data.toString()));
          } catch(e) {
            reject(e);
          }
        });
      });
    });
  },
  /**
   * @async 获取 WebSocket/Socket 的帧数据
   * @param {Object} options - 配置对象
   * @param {string} options.reqId - 请求唯一标识 ID，用于链路追踪
   * @param {number} [options.count] - 本次查询返回的最大记录数。取值范围：1 ~ 120（含），默认为 120
   * @param {boolean} [options.latest=false] - 是否仅获取最新的 count 条数据（需外部定义 count）
   *                                           - true：配合 startId 或 startTime 返回最新数据
   *                                           - false：配合 startId 或 startTime 进行增量拉取
   * @param {string|number} [options.startId] - 游标 ID，获取记录 ID 大于此值的增量数据
   *                                            若同时存在 startTime，取离最新数据最近的那个
   * @param {number} [options.startTime] - 起始时间戳（Unix 毫秒级），获取生成时间大于此值的增量数据
   *                                       若同时存在 startId，取离最新数据最近的那个
   * @param {string} [options.from] - 过滤从哪里发出的请求，默认为全部
   *                                - client：表示只获取从客户端发出的帧数据
   *                                - server：表示只获取从服务端发出的帧数据
   *                                - 其它：表示获取该连接的所有帧数据
   *
   * @example
   * // 使用游标增量拉取
   * getFrames({ reqId: '1784885309943-086', startId: '1784903620142-000', startTime: 1784903620156, count: 10, from: 'client' });
   *
   * @example
   * // 直接获取最新数据（需配合 count）
   * getFrames({ reqId: '1784885309943-086', startId: '1784903620142-000', startTime: 1784903620156, latest: true });
   */
  getFrames: function(options) {
    if (isString(options)) {
      options = { reqId: options };
    } else if (!options || !options.reqId) {
      throw new Error('reqId is required');
    }
    return request({ url: 'frames', data: options });
  },
  request: function(options) {
    var base64;
    var body;
    if (options.body) {
      if (Buffer.isBuffer(options.body)) {
        base64 = options.body.toString('base64');
      } else {
        body = toString(options.body);
      }
    } else if (options.base64) {
      base64 = options.base64;
    }
    return request({
      url: 'composer',
      data: {
        rules: options.rules,
        useH2: options.enableH2 || options.enableHTTP2 ? 1 : '',
        needResponse: options.needResponse !== false,
        url: options.url,
        headers: options.headers,
        method: options.method,
        body: body,
        base64: base64,
        repeatCount: options.times,
        disabledGlobalRules: options.disabledGlobalRules
      }
    });
  },
  abort: async function(reqId) {
    if (Array.isArray(reqId)) {
      reqId = reqId.join();
    }
    if (!reqId) {
      return;
    }
    await request({ url: 'abort', data: { list: reqId } });
  }
};

async function disableAllRules(disabled) {
  await request({ url: 'rules/disable-all-rules', data: 'disabledAllRules=' + (disabled ? 1 : 0) });
}

function getValue(item) {
  return item.value;
}

function checkSuccess(data) {
  return data.ec === 0;
}

exports.rules = {
  getStatus: function() {
    return request('rules/status');
  },
  turnOff: function() {
    return disableAllRules(true);
  },
  turnOn: function() {
    return disableAllRules(false);
  },
  isMultiSelect: function() {
    return request('rules/is-multi-select').then(function(data) {
      return data.multiSelect;
    });
  },
  setMultiSelect: async function(multiSelect) {
    await request({ url: 'rules/allow-multiple-choice', data: 'allowMultipleChoice=' + (multiSelect ? 1 : 0) });
  },
  setLaterFirst: async function (laterRulesFirst) {
    await request({ url: 'rules/enable-back-rules-first', data: 'backRulesFirst=' + (laterRulesFirst ? 1 : 0) });
  },
  getList: function() {
    return request('rules/list').then(function(data) {
      return data.list.map(function(item) {
        return {
          name: item.name,
          value: item.data || '',
          selected: item.selected
        };
      });
    });
  },
  add: async function(name, value, selected) {
    var addToTop = false;
    if (selected && typeof selected !== 'boolean') {
      addToTop = selected.addToTop || selected.top;
      selected = selected.selected;
    }
    var data = { name: name, value: value, selected: selected, addToTop: addToTop };
    await request({ url: 'rules/add', data: data });
  },
  get: function(name) {
    return name ? request('rules/value?name=' + encodeURIComponent(name)).then(getValue) : null;
  },
  select: function(name) {
    return !!name && request({ url: 'rules/select2', data: { name: name } }).then(checkSuccess);
  },
  unselect: function(name) {
    var data ={ name: name === undefined ? false : name };
    return request({ url: 'rules/unselect2', data: data }).then(checkSuccess);
  },
  moveToTop: function(name) {
    return isString(name) && request({ url: 'rules/move-top', data: { name: name } })
      .then(checkSuccess);
  }
};

exports.values = {
  getList: function() {
    return request('values/list').then(function(data) {
      return data.list.map(function(item) {
        return {
          name: item.name,
          value: item.data || ''
        };
      });
    });
  },
  get: function(name) {
    return name ? request('values/value?key=' + encodeURIComponent(name)).then(getValue) : null;
  },
  add: async function(name, value) {
    await request({ url: 'values/add', data: { name: name, value: value } });
  }
};

async function disableAllPlugins(disabled) {
  await request({ url: 'plugins/disable-all-plugins', data: 'disabledAllPlugins=' + (disabled ? 1 : 0) });
}

function disablePlugin(name, disabled) {
  return request({ url: 'plugins/disable-plugin', data: { name: name, disabled: disabled ? 1 : 0 } }).then(function(data) {
    return data.exists;
  });
}

exports.plugins = {
  getStatus: function() {
    return request('plugins/status');
  },
  turnOff: function() {
    return disableAllPlugins(true);
  },
  turnOn: function() {
    return disableAllPlugins(false);
  },
  getList: function() {
    return request('plugins/list');
  },
  get: function(name) {
    return name ? request('plugins/plugin?name=' + encodeURIComponent(name)).then(function(data) {
      return data.plugin;
    }) : undefined;
  },
  select: function(name) {
    return disablePlugin(name, false);
  },
  unselect: function(name) {
    return disablePlugin(name, true);
  }
};

function getText(data, charset) {
  if (!data) {
    return '';
  }
  if (!Buffer.isBuffer(data)) {
    if (!isString(data)) {
      data = data.base64;
      if (!isString(data)) {
        return '';
      }
    }
    data = Buffer.from(data, 'base64');
  }
  return common.bufferToString(data, charset);
}

function getUtf8Buf(data, charset) {
  if (isString(data)) {
    data = Buffer.from(data, 'base64');
  } else if (!Buffer.isBuffer(data)) {
    return Buffer.from(toString(data));
  }
  return common.getUtf8Buf(data, charset);
}

function getReqBody(req) {
  req = req.req || req;
  return req ? getText(req.base64) : '';
}

function getResBody(res) {
  res = res.res || res;
  return res ? getText(res.base64) : '';
}

function getHttpVersion(req) {
  return 'HTTP/' + ((req && req.httpVersion) || '1.1');
}

function getRawReq(session) {
  var req = session.req || session;
  if (!req) {
    return '';
  }
  return getHttpMeta(req.method, session.url, getHttpVersion(req), req.headers) + getReqBody(req);
}

function getRawRes(session) {
  var res = session.res || session;
  if (!res) {
    return '';
  }
  var msg = res.statusMessage || STATUS_CODES[res.statusCode] || '';
  return getHttpMeta(getHttpVersion(session.req), res.statusCode, msg, res.headers) + getResBody(res);
}

function getRules(rules) {
  rules = rules.rules || rules;
  var result = [];
  if (!rules) {
    return result;
  }
  var addRule = function(rule) {
    var raw = rule && rule.raw;
    if (isString(raw) && result.indexOf(raw) === -1) {
      result.push(raw);
    }
  };
  Object.keys(rules).forEach(function(name) {
    var rule = rules[name];
    if (Array.isArray(rule.list)) {
      rule.list.forEach(addRule);
    } else {
      addRule(rule);
    }
  });
  return result;
}

function isNum(val) {
  return typeof val === 'number' && !isNaN(val);
}

function getDiffTime(start, end) {
  return isNum(start) && isNum(end) ? end - start : null;
}

function getTimings(session) {
  var startTime = session.startTime;
  var requestTime = session.requestTime;
  var responseTime = session.responseTime;
  var dnsTime = session.dnsTime;
  var endTime = session.endTime;

  return {
    start: startTime, // 请求开始的时间戳
    ttfb: session.ttfb >= 0 ? session.ttfb : null, // 首字节时间
    dns: getDiffTime(startTime, dnsTime), // dns 解析耗时
    connect: getDiffTime(dnsTime, session.connectTime), // tcp 连接耗时（从dns结束到建立连接耗时）
    request: getDiffTime(dnsTime, requestTime), // 请求发送耗时（从dns结束到请求结束耗时）
    response: getDiffTime(requestTime, responseTime), // 响应接收耗时（从请求结束到接收到响应头耗时）
    download: getDiffTime(responseTime, endTime), // 下载耗时（从接收到响应头到接收完响应体耗时）
    total: getDiffTime(startTime, endTime) // 总耗时
  };
}
// 支持从本地文件或远程 URL 加载操作值的协议列表
var REMOTE_LOAD_PROTOS = ['reqHeaders', 'reqCors', 'reqCookies', 'pathReplace', 'urlParams',
  'reqMerge', 'reqReplace', 'auth', 'tlsOptions', 'reqBody', 'reqPrepend', 'reqAppend', 'resHeaders',
  'resCors', 'resCookies', 'resReplace', 'resMerge', 'trailers', 'resBody', 'resPrepend', 'resAppend',
  'htmlAppend', 'jsAppend', 'cssAppend,', 'htmlBody', 'jsBody', 'cssBody', 'htmlPrepend', 'jsPrepend',
  'cssPrepend', 'frameScript', 'reqScript', 'resScript', 'log', 'file', 'tpl', 'xfile', 'xtpl', 'rawfile',
  'xrawfile'];
// 匹配位置字段列表
var PATTERN_FIELDS = ['url', 'keyword', 'm', 'method', 'reqH', 'reqHeader', 'reqHeaders',
  'b', 'body', 'reqBody', 's', 'statusCode', 'status', 'resH', 'resHeader', 'resHeaders'];
// 随机 key 的递增索引，超过上限后回绕，避免长度无限增长
var randomIndex = 0;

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
  var count = 3;
  var result = value.match(/^```+/mg);
  if (result) {
    result = result.map(function(item) {
      return item.length;
    });
    for (var i = 0, len = result.length; i <= len; i++) {
      if (result.indexOf(count) === -1) {
        break;
      }
      ++count;
    }
  }
  var boundary = Array(count + 1).join('`');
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
  key = isString(key) && !/[^\w!#$%&'*+.^`|~-]/.test(key) ?  key.toLowerCase() : '';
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
  var protocol = (item.exclude ? 'ex' : 'in') + 'cludeFilter://';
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
  var value = item.value;
  var prefix;
  if (value[0] === '?') {
    prefix = '^**/**';
  } else {
    var isRegExp = common.isRegExp(value);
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

function createPattern(list) {
  if (!list) {
    return '';
  }
  if (!Array.isArray(list)) {
    list = [list];
  }
  var len = list.length;
  if (!len) {
    return '';
  }
  var result = [];
  var urlPattern;
  var key;
  var push = function(p) {
    if (result.indexOf(p) === -1) {
      result.push(p);
    }
  };
  var add = function(item, name, key) {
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
    var name = item.name || 'url';
    if (PATTERN_FIELDS.indexOf(name) === -1) {
      return;
    }
    var value = item.value;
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
      key = getHeaderKey(item.key);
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
      key = getHeaderKey(item.key);
      return add(item, 'resH', key);
    }
  });
  if (urlPattern || result.length) {
    result.unshift(urlPattern || '*');
  }
  return result.join(' ');
}

/**
 * Create an operation string from a list of operation items.
 *
 * `list` 支持以下三种形态（与文末附带的 JSON Schema 一致）：
 *   1. string —— 单个字符串操作项；
 *   2. { name: string, value?: string | object } —— 单个命名操作项；
 *      `name` 不能包含空白字符（pattern `^\S+$`），`value` 可为字符串或对象；
 *   3. Array<{ name: string, value?: string | object }> —— 由命名操作项组成的数组。
 *
 * 序列化规则：
 *   - 命名项统一输出为 `name://value`；`name` 末尾的 `:/` 或 `://` 会被去除；
 *   - `value` 为空或不含空白字符时直接内联拼接；若协议支持远程加载（REMOTE_LOAD_PROTOS）
 *     且 `value` 非空，则渲染为 `name://(value)`；
 *   - `value` 含空白字符时：
 *       · 支持远程加载的协议，或 `ua` 协议：把 `value` 抽取为独立的 `{key}` 占位块，
 *         追加到结果末尾，主串中用 `name://{key}` 引用（避免含空格的协议内容被错误切分）；
 *       · 其他协议：不支持含空格的 `value`，记录该协议名并在最后抛出错误；
 *   - 空值项（null / undefined / 空串 / 无 `name`）会被过滤掉。
 *
 * @param {Array|Object|string} list - 操作项集合：可为单个字符串、单个 {name, value} 对象，
 *   或由上述对象组成的数组。
 * @returns {string} 格式化后的操作字符串；`list` 为空时返回空字符串。
 * @throws {Error} 当非远程协议（且非 `ua`）的 `value` 含空白字符时抛出，
 *   消息形如 `name1, name2 protocol opValue cannot contain spaces`。
 *
 * @example
 * createOperation('');
 * // => ''
 *
 * createOperation(['foo', 'bar']);
 * // => 'foo bar'
 *
 * createOperation({ name: 'foo', value: 'bar' });
 * // => 'foo://bar'   // value 不含空白时直接内联
 *
 * @see 下方 JSON Schema 描述了 `list` 允许的结构：
 * {
 *   "$schema": "https://json-schema.org/draft/2020-12/schema",
 *   "$defs": {
 *     "namedValue": {
 *       "type": "object",
 *       "properties": {
 *         "name": {
 *           "type": "string",
 *           "pattern": "^\\S+$"
 *         },
 *         "value": {
 *           "oneOf": [
 *             { "type": "string" },
 *             { "type": "object" }
 *           ]
 *         }
 *       },
 *       "required": ["name"],
 *       "additionalProperties": false
 *     }
 *   },
 *   "oneOf": [
 *     {
 *       "type": "string",
 *       "pattern": "^\\S+$"
 *     },
 *     { "$ref": "#/$defs/namedValue" },
 *     {
 *       "type": "array",
 *       "items": { "$ref": "#/$defs/namedValue" }
 *     }
 *   ]
 * }
 */
function createOperation(list) {
  if (!list) {
    return '';
  }
  if (!Array.isArray(list)) {
    list = [list];
  }
  var errorsProtocols = [];
  var values = [];
  list = list.map(function(item) {
    if (!item || typeof item === 'string') {
      return item;
    }
    var name = item && item.name;
    name = noSpace(name) && name.replace(/:\/*$/, '');
    if (!name) {
      return;
    }
    var value = toString(item.value);
    var supportRemoteLoad = REMOTE_LOAD_PROTOS.indexOf(name) !== -1;
    if (!supportRemoteLoad) {
      value = value.trim();
    }
    if (!value || noSpace(value)) {
      if (value && name !== 'log' && (supportRemoteLoad || (value[0] === '(' && value[value.length - 1] === ')'))) {
        value = '(' + value + ')';
      }
      return name + '://' + value;
    }
    // ua 不支持从本地路径或远程 URL 加载内容，但操作内容支持空格
    if (!supportRemoteLoad && name !== 'ua') {
      errorsProtocols.push(name);
      return '';
    }
    var key = getRandomKey(name);
    values.push(getInlineValue(value, key));
    return name + '://' + '{' + key + '}';
  });
  if (errorsProtocols.length) {
    throw new Error(errorsProtocols.join(', ') + ' protocol opValue cannot contain spaces');
  }
  return list.filter(noSpace).join(' ') + (values.length ? '\n\n' + values.join('\n\n') : '');
}

/**
 * Create a rule string by combining a pattern string and an operation string.
 *
 * 依次调用 `createPattern(pattern)` 与 `createOperation(operation)`，
 * 用单个空格 `' '` 将两者拼接为一个规则字符串。
 *
 * 拼接规则：
 *   - pattern 侧：`createPattern(pattern)` 返回 falsy（空串 `''`、`undefined` 等）时，
 *     回退为 `'*'`；否则使用其返回值。因此正常情况下不会出现前导空格。
 *   - operation 侧：直接使用 `createOperation(operation)` 的返回值，**不做空值回退**。
 *     若其返回 `''`，结果会带尾随空格；若两者皆空，结果为 `'* '`。
 *   - 因此返回值形态为 `"<pattern> <operation>"`：pattern 缺省为 `'*'`，
 *     operation 缺省为 `''`（此时产生尾随空格）。
 *
 * @param {Array|Object|string} [pattern] - 传给 `createPattern` 的 pattern 项，可省略。
 *   形态见 `createPattern` 的说明，支持以下三种：
 *     · `string` —— 不含空白字符的字符串项；
 *     · `{ name?, key?, value, exclude? }` —— 单个命名项：
 *        `name` 缺省或空串时按 `url` 处理；`key` 用于请求头/响应头类字段；
 *        `value` 必填，为不含空白字符的非空字符串、布尔值或数字；
 *        `exclude` 仅对 `url` 分支生效，为 true 时该项作为排除模式；
 *     · `Array<string | 上述对象>` —— 由字符串项与命名项混排组成的数组。
 *   省略、`null` / `undefined` 或为空时，pattern 部分回退为 `'*'`。
 * @param {Array|Object|string} [operation] - 传给 `createOperation` 的 operation 项，可省略。
 *   形态见 `createOperation` 的说明，支持以下三种：
 *     · `string` —— 单个字符串操作项；
 *     · `{ name, value? }` —— 单个命名操作项，`name` 不能含空白字符，
 *       输出时末尾的 `:/` 或 `://` 会被去除；`value` 可为字符串或对象；
 *     · `Array<string | { name, value? }>` —— 由字符串项与命名项组成的数组。
 *   省略或为空时，operation 部分为空，结果会带尾随空格。
 * @returns {string} 形如 `"<pattern> <operation>"` 的规则字符串：
 *   - pattern 与 operation 均有效：`"<pattern> <operation>"`；
 *   - pattern 为空、operation 有效：`"* <operation>"`；
 *   - pattern 有效、operation 为空：`"<pattern> "`（尾随空格）；
 *   - 两者皆空：`"* "`。
 * @throws {Error} 当 `createOperation` 遇到非远程协议（且非 `ua`）的 `value` 含空白字符时抛出，
 *   消息形如 `name1, name2 protocol opValue cannot contain spaces`；该异常会从本函数透传，
 *   `createRule` 不捕获。
 *
 * @example
 * // pattern 与 operation 均有效
 * createRule(
 *   { name: 'url', value: 'a.com' },
 *   { name: 'reqHeaders', value: 'x=1' }
 * );
 * // => 'a.com reqHeaders://x=1'
 *
 * @example
 * // pattern 为空，回退为 '*'
 * createRule('', { name: 'reqHeaders', value: 'x=1' });
 * // => '* reqHeaders://x=1'
 *
 * @example
 * // operation 省略，结果带尾随空格
 * createRule({ name: 'url', value: 'a.com' });
 * // => 'a.com '
 *
 * @example
 * // 两者皆省略
 * createRule();
 * // => '* '
 *
 * @example
 * // pattern 为数组，含排除项与命名项
 * createRule(
 *   [
 *     { name: 'url', value: 'a.com', exclude: true },
 *     { name: 'm', value: 'GET' }
 *   ],
 *   'foo'
 * );
 * // => '* excludeFilter:///a\.com/i includeFilter://m:GET foo'
 *
 * @remarks
 * - pattern 侧：`||` 只拦截 falsy 值。按 `createPattern` 的契约，其应返回 `''` 或
 *   有效字符串，因此正常不会出现仅含空白的返回值；若未来实现返回仅含空白的字符串
 *   （如 `'  '`，truthy），则不会被回退为 `'*'`，结果会多出空格。
 * - operation 侧：本函数**不对 `createOperation` 做空值处理**。若其返回空字符串，
 *   结果会出现尾随空格（如 `'<pattern> '`）；两者皆空时结果为 `'* '`。
 *   若希望避免，调用方可先 `createOperation(...).trim()`，或对本函数结果做 `trim()`。
 * - `pattern` / `operation` 均为可选位置参数：省略、传 `null` / `undefined` 时分别等价于
 *   `createPattern(undefined)` / `createOperation(undefined)`，即 pattern 回退为 `'*'`、
 *   operation 视为空串。任一参数传入非对象、非字符串值（如数字、布尔）时不会抛错，
 *   分别交由 `createPattern` / `createOperation` 的容错逻辑处理。
 * - `createOperation` 可能因协议 `value` 含空白而抛错，该异常不会在本函数内被捕获。
 *
 * @see createPattern
 * @see createOperation
 * @see 下方 JSON Schema 描述了 `createRule(pattern, operation)` 两个位置参数的形态
 *   （两项均可缺省；分别复用 `createPattern` / `createOperation` 的入参契约，数组项同时允许字符串与命名对象）：
 * {
 *   "$schema": "https://json-schema.org/draft/2020-12/schema",
 *   "title": "CreateRuleArgs",
 *   "description": "createRule 的两个位置参数：第 0 项为 pattern，第 1 项为 operation，均可缺省。",
 *   "type": "array",
 *   "prefixItems": [
 *     { "$ref": "#/$defs/patternList" },
 *     { "$ref": "#/$defs/operationList" }
 *   ],
 *   "items": false,
 *   "minItems": 0,
 *   "maxItems": 2,
 *   "$defs": {
 *     "noSpaceString": {
 *       "type": "string",
 *       "pattern": "^\\S+$",
 *       "description": "不含空白字符的非空字符串。"
 *     },
 *     "patternNameEnum": {
 *       "type": "string",
 *       "enum": [
 *         "", "url",
 *         "m", "method",
 *         "reqH", "reqHeader", "reqHeaders",
 *         "b", "body", "reqBody",
 *         "s", "statusCode", "status",
 *         "resH", "resHeader", "resHeaders"
 *       ],
 *       "description": "pattern 项的字段名。缺省或空串时业务上按 url 处理。"
 *     },
 *     "patternItem": {
 *       "type": "object",
 *       "description": "单个命名 pattern 项。",
 *       "properties": {
 *         "name": {
 *           "$ref": "#/$defs/patternNameEnum",
 *           "default": "url",
 *           "description": "可选。缺省或为空字符串时，业务上默认视为 url；JSON Schema 的 default 仅为注解，不会自动填充。"
 *         },
 *         "key": {
 *           "$ref": "#/$defs/noSpaceString",
 *           "description": "可选；用于 reqH / resH 等请求头、响应头类字段，必须是不含空白字符的非空字符串。"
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
 *           "description": "可选。为 true 时该项作为排除模式，仅对 url 分支生效，启用 excludeFilter 功能。"
 *         }
 *       },
 *       "required": ["value"],
 *       "additionalProperties": false
 *     },
 *     "patternList": {
 *       "description": "createPattern 的入参：字符串、命名对象或二者混排的数组。",
 *       "oneOf": [
 *         { "$ref": "#/$defs/noSpaceString" },
 *         { "$ref": "#/$defs/patternItem" },
 *         {
 *           "type": "array",
 *           "items": {
 *             "oneOf": [
 *               { "$ref": "#/$defs/noSpaceString" },
 *               { "$ref": "#/$defs/patternItem" }
 *             ]
 *           }
 *         }
 *       ]
 *     },
 *     "operationItem": {
 *       "type": "object",
 *       "description": "单个命名 operation 项。",
 *       "properties": {
 *         "name": {
 *           "type": "string",
 *           "pattern": "^\\S+$",
 *           "description": "协议/操作名，不能包含空白字符。输出时末尾的 ':/' 或 '://' 会被去除。"
 *         },
 *         "value": {
 *           "description": "可选；字符串或对象。含空白字符时仅 REMOTE_LOAD_PROTOS 中的协议或 ua 协议支持，其余会抛错。",
 *           "oneOf": [
 *             { "type": "string" },
 *             { "type": "object" }
 *           ]
 *         }
 *       },
 *       "required": ["name"],
 *       "additionalProperties": false
 *     },
 *     "operationList": {
 *       "description": "createOperation 的入参：字符串、{name, value} 对象或由它们组成的数组。",
 *       "oneOf": [
 *         { "$ref": "#/$defs/noSpaceString" },
 *         { "$ref": "#/$defs/operationItem" },
 *         {
 *           "type": "array",
 *           "items": {
 *             "oneOf": [
 *               { "$ref": "#/$defs/noSpaceString" },
 *               { "$ref": "#/$defs/operationItem" }
 *             ]
 *           }
 *         }
 *       ]
 *     }
 *   }
 * }
 */
function createRule(pattern, operation) {
  return (createPattern(pattern) || '*') + ' ' + createOperation(operation);
}

exports.createPattern = createPattern;
exports.createOperation = createOperation;
exports.createRule = createRule;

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
function keywordToRegexString(keyword, ignore) {
  if (!keyword) {
    throw new Error('keyword is required');
  }
  keyword = keyword.replace(/[|/\\{}()[\]^$+?*.]/g, '\\$&');
  return '/' + keyword + '/' + (ignore ? 'i' : '');
}


exports.utils = {
  keywordToRegexString: keywordToRegexString,
  keywordToRegexpString: keywordToRegexString,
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
  createKeyValue: function(value, name) {
    value = toString(value);
    if (name && value && !noSpace(value) && REMOTE_LOAD_PROTOS.indexOf(name) === -1 && name !== 'ua') {
      throw new Error(name + ' values cannot contain spaces');
    }
    var key = getRandomKey(name);
    return [key, getInlineValue(value, key)];
  },
  getSavedFilename: getSavedFilename,
  getSavedFileItem: getSavedFileItem,
  createPattern: createPattern,
  createOperation: createOperation,
  createRule: createRule,
  isUtf8: isUtf8,
  getText: getText,
  getUtf8Buf: getUtf8Buf,
  getReqBody: getReqBody,
  getResBody: getResBody,
  getReqJson: function(session) {
    return JSON.parse(getReqBody(session));
  },
  getResJson: function(session) {
    return JSON.parse(getResBody(session));
  },
  getRawReq: getRawReq,
  getRawRes: getRawRes,
  getRules: getRules,
  getTimings: getTimings
};
