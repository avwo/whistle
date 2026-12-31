var http = require('http');
var path = require('path');
var os = require('os');
var fs = require('fs');
var vm = require('vm');
var net = require('net');
var crypto = require('crypto');
var fse = require('fs-extra2');
var qs = require('querystring');
var extend = require('extend');
var LRU = require('lru-cache');
var iconv = require('iconv-lite');
var zlib = require('zlib');
var dns = require('dns');
var mime = require('mime');
var PipeStream = require('pipestream');
var protoMgr = require('../rules/protocols');
var logger = require('./logger');
var config = require('../config');
var isUtf8 = require('./is-utf8');
var fileMgr = require('./file-mgr');
var httpMgr = require('./http-mgr');
var ReplacePatternTransform = require('./replace-pattern-transform');
var common = require('./common');
var proc = require('./process');
var parseUrl = require('./parse-url');
var h2Consts = require('http2').constants;

var protocols = protoMgr.protocols;
var resProtocols = protoMgr.resProtocols;
var uid = config.uid;
var trimStr = common.trimStr;
var parseQuery = common.parseQuery;
var supportsZstd = common.supportsZstd;
var isLocalIp = common.isLocalIp;
var getStat = common.getStat;
var toBuffer = common.toBuffer;
var pendingFiles = {};
var localIpCache = new LRU({ max: 120 });
var LOCALHOST = '127.0.0.1';
var aliasProtocols = protoMgr.aliasProtocols;
var END_SLASH_RE = /[/\\]$/;
var GEN_URL_RE = /^\s*(?:https?:)?\/\/\w[^\s]*\s*$/i;
var CORS_KEY_RE = /^(?:enable|use-credentials|useCredentials|credentials)$/i;
var NON_LATIN1_RE = /[^\x00-\xFF]/;
var SCRIPT_START = toBuffer('<script');
var SCRIPT_END = toBuffer('</script>');
var STYLE_START = toBuffer('<style>');
var STYLE_END = toBuffer('</style>');
var PROXY_RE = /^x?(?:socks|https?-proxy|proxy|internal(?:-https)?-proxy)$/;
var SEP_RE = /[|&]/;
var CONNECTION_HEADER_RE = /^(?:connection|content-length|host|http2-settings|keep-alive|proxy-authenticate|proxy-authorization|proxy-connection|te|trailer|transfer-encoding|upgrade)$/;
// Node's HTTP/2 client rejects arrays with multiple values for these fields.
var H2_SINGLE_VALUE_HEADERS = new Set([
  'access-control-allow-credentials', 'access-control-max-age', 'access-control-request-method',
  'age', 'authorization', 'content-encoding', 'content-language', 'content-location',
  'content-md5', 'content-range', 'content-type', 'date', 'dnt', 'etag', 'expires',
  'from', 'if-match', 'if-modified-since', 'if-none-match', 'if-range',
  'if-unmodified-since', 'last-modified', 'location', 'max-forwards', 'range',
  'referer', 'retry-after', 'tk', 'upgrade-insecure-requests', 'user-agent', 'x-content-type-options'
]);
var END_RE = /[/\\]$/;
var EXPIRED_SEC = -123456;
var EXP_COOKIE = { maxAge: EXPIRED_SEC, path: '/' };
var EXP_SECURE_COOKIE = { maxAge: EXPIRED_SEC, path: '/', secure: true };
var EXP_COOKIE_D = { maxAge: EXPIRED_SEC, path: '/' };
var EXP_SECURE_COOKIE_D = { maxAge: EXPIRED_SEC, path: '/', secure: true };
var TIMEOUT_ERR = common.TIMEOUT_ERR;
var SUB_MATCH_RE = /\$[&\d]/;
var PROTO_NAME_RE = /^([\w.-]+):\/\//;
var replacePattern = ReplacePatternTransform.replacePattern;
var cryptoConsts = crypto.constants || {};
var EMPTY_BUFFER = toBuffer('');
var encodeHtml = common.encodeHtml;
var lowerCaseify = common.lowerCaseify;
var removeIPV6Prefix = common.removeIPV6Prefix;
var hasBody = common.hasBody;
var hasProtocol = common.hasProtocol;
var removeProtocol = common.removeProtocol;
var getTlsOptions = common.getTlsOptions;
var isUrl = common.isUrl;
var joinIpPort = common.joinIpPort;
var getContentEncoding = common.getContentEncoding;
var getUnzipStream = common.getUnzipStream;
var toLowerCase = common.toLowerCase;
var safeEncodeURIComponent = common.safeEncodeURIComponent;
var encodeNonLatin1Char = common.encodeNonLatin1Char;
var toUpperCase = common.toUpperCase;
var getCharset = common.getCharset;
var hasRequestBody = common.hasRequestBody;
var parseRawJson = common.parseRawJson;
var getMatcher = common.getMatcher;
var getMatcherValue = common.getMatcherValue;
var getRemoteAddr = common.getRemoteAddr;
var getRemotePort = common.getRemotePort;
var isRegExp = common.isRegExp;
var workerIndex = process.env && process.env.workerIndex;
var INTERNAL_ID = Date.now().toString(16) +  Math.floor(Math.random() * 10000000).toString(16);
var pluginMgr;
var RESOLVE_KEY_RE = /^re[qs]Merge:\/\//;
var CONTROL_RE =
  /[\u001e\u001f\u200e\u200f\u200d\u200c\u202a\u202d\u202e\u202c\u206e\u206f\u206b\u206a\u206d\u206c]+/g;
var MULTI_LINE_VALUE_RE =
  /^[^\n\r\S]*(```+)[^\n\r\S]*(\S+)[^\n\r\S]*[\r\n](?:([\s\S]*?)[\r\n])??[^\n\r\S]*\1\s*$/gm;
var PATH_RE = /^[\w./-]+$/;
var SLASH_RE = /[\\/]/;
var ROOT_STYLE = ':root{background-color:#121212;color:#f0f0f0;}';
var THEME_STYLE = '<style>@media (prefers-color-scheme: dark) {:not([data-theme="light"])'
  + ROOT_STYLE + '}\n' + '[data-theme="dark"]' + ROOT_STYLE + '</style>\n';

var SNI_PLUGIN_HEADER = 'x-whistle-sni-plugin-' + uid;
var INTERNAL_ID_HEADER = 'x-whistle-internal-id';
var TEMP_TUNNEL_DATA_HEADER = 'x-whistle-tunnel-data-' + uid;
var TUNNEL_DATA_HEADER = 'x-whistle-tunnel-data';
var FWD_HOST_HEADER = 'x-forwarded-host';
var FWD_PROPS_HEADER = 'x-whistle-forwarded-props';
var REAL_HOST_HEADER = common.REAL_HOST_HEADER;
var HTTPS_PROTO_HEADER = 'x-forwarded-proto';
var clientIpKey = common.CLIENT_IP_HEADER;
var clientInfoKey = config.CLIENT_INFO_HEADER;

exports.SNI_PLUGIN_HEADER = SNI_PLUGIN_HEADER;
exports.INTERNAL_ID_HEADER = INTERNAL_ID_HEADER;
exports.TEMP_TUNNEL_DATA_HEADER = TEMP_TUNNEL_DATA_HEADER;
exports.TUNNEL_DATA_HEADER = TUNNEL_DATA_HEADER;
exports.REAL_HOST_HEADER = REAL_HOST_HEADER;
exports.HTTPS_PROTO_HEADER = HTTPS_PROTO_HEADER;
exports.ADDITIONAL_HEAD = 'x-whistle-additional-headers';

workerIndex = workerIndex >= 0 ? common.padLeft(config.workerIndex, 3) : '';


exports.sendRes = common.sendRes;
exports.setDelayTimer = common.setDelayTimer;
exports.clearDelayTimer = common.clearDelayTimer;
exports.trimStr = trimStr;
exports.THEME_STYLE = THEME_STYLE;
exports.encodeNonLatin1Char = encodeNonLatin1Char;
exports.isJson = common.isJson;
exports.encodeURIComponent = safeEncodeURIComponent;
exports.getStat = getStat;
exports.toLowerCase = toLowerCase;
exports.toUpperCase = toUpperCase;
exports.getCharset = getCharset;
exports.getContentEncoding = getContentEncoding;
exports.getUnzipStream = getUnzipStream;
exports.hasRequestBody = hasRequestBody;
exports.TIMEOUT_ERR = TIMEOUT_ERR;
exports.getTlsOptions = getTlsOptions;
exports.encodeHtml = encodeHtml;
exports.hasProtocol = hasProtocol;
exports.removeProtocol = removeProtocol;
exports.parseRawJson = parseRawJson;
exports.getMatcherValue = getMatcherValue;
exports.setProtocol = common.setProtocol;
exports.getProtocol = common.getProtocol;
exports.replaceProtocol = common.replaceProtocol;
exports.getMethod = common.getMethod;
exports.sendGzip = common.sendGzip;
exports.sendGzipText = common.sendGzipText;
exports.getPureUrl = common.getPureUrl;
exports.isTunnelHost = common.isTunnelHost;
exports.joinIpPort = joinIpPort;
exports.isWebSocket = common.isWebSocket;
exports.wrapRuleValue = common.wrapRuleValue;
exports.createTransform = common.createTransform;
exports.readFileSync = common.readFileTextSync;
exports.parseHeaders = common.parseHeaders;
exports.connect = common.connect;
exports.isUrl = isUrl;
exports.workerIndex = workerIndex;
exports.proc = proc;
exports.INTERNAL_ID = INTERNAL_ID;
// 避免属性被 stringify ，减少冗余数据传给前端
exports.PLUGIN_VALUES = Symbol('values');
exports.PLUGIN_MENU_CONFIG = Symbol('menuConfig');
exports.PLUGIN_INSPECTOR_CONFIG = Symbol('inspectorConfig');
exports.drain = require('./drain');
exports.isWin = process.platform === 'win32';
exports.isUtf8 = isUtf8;
exports.isRegExp = isRegExp;
exports.WhistleTransform = require('./whistle-transform');
exports.ReplacePatternTransform = ReplacePatternTransform;
exports.replacePattern = replacePattern;
exports.ReplaceStringTransform = require('./replace-string-transform');
exports.SpeedTransform = require('./speed-transform');
exports.FileWriterTransform = require('./file-writer-transform');
exports.getServer = require('hagent').getServer;
exports.parseUrl = parseUrl;
exports.parseQuery = parseQuery;
exports.localIpCache = localIpCache;
exports.getRemoteAddr = getRemoteAddr;
exports.getRemotePort = getRemotePort;
exports.listenerCount = require('./patch').listenerCount;
exports.EMPTY_BUFFER = EMPTY_BUFFER;

var NOT_SUPPORTED_ERR = new Error('Unsupported');
NOT_SUPPORTED_ERR.code = 502;

function request(options, callback) {
  if (options && options.isInternalReq) {
    return callback && callback(NOT_SUPPORTED_ERR, '', '');
  }
  return httpMgr.request(common.setInternalOptions(options, config, true), callback);
}

exports.request = request;

function getInlineKey(key, file) {
  return file ? key + '\n\r' + file : key;
}

exports.getInlineKey = getInlineKey;

function resolveInlineValues(str, inlineValues, file) {
  str = str && str.replace(CONTROL_RE, '').trim();
  if (!str || str.indexOf('```') === -1) {
    return str;
  }
  return str.replace(MULTI_LINE_VALUE_RE, function (_, __, key, value) {
    key = getInlineKey(key, file);
    if (inlineValues && inlineValues[key] == null) {
      inlineValues[key] = value || '';
    }
    return '';
  });
}

exports.resolveInlineValues = resolveInlineValues;

exports.getPluginFile = function(name) {
  return 'Plugin: ' + name;
};

exports.toPrivateValues = function(vals, file) {
  if (!vals) {
    return vals;
  }
  var keys = Object.keys(vals);
  if (!keys.length) {
    return vals;
  }
  var result = {};
  keys.forEach(function(key) {
    result[getInlineKey(key, file)] = vals[key];
  });
  return result;
};

function setSecureOptions(options) {
  var secureOptions = cryptoConsts.SSL_OP_ALLOW_UNSAFE_LEGACY_RENEGOTIATION;
  if (secureOptions) {
    options.secureOptions = secureOptions;
  }
  return options;
}

exports.setSecureOptions = setSecureOptions;

function noop(_) {
  return _;
}

exports.noop = noop;

function isCiphersError(e) {
  var c = e.code;
  return (
    c === 'EPROTO' || c === 'ERR_SSL_BAD_ECPOINT' || c === 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH' ||
    String(e.message).indexOf('disconnected before secure TLS connection was established') !== -1
  );
}

exports.isCiphersError = isCiphersError;

exports.setFramesMode = function(headers, enable) {
  if (enable) {
    headers['x-whistle-frames-mode'] = '1';
  } else {
    delete headers['x-whistle-frames-mode'];
  }
};

function getScriptProps(props) {
  var result = '';
  if (props['use-credentials'] || props.useCredentials){
    result += ' crossorigin="use-credentials"';
  } else if (props.anonymous) {
    result += ' crossorigin="anonymous"';
  } else if (props.crossorigin) {
    result += ' crossorigin';
  }
  if (props.defer) {
    result += ' defer';
  }
  if (props.async) {
    result += ' async';
  }
  if (props.nomodule) {
    result += ' nomodule';
  }
  if (props.module) {
    result += ' type="module"';
  } else if (props.importmap) {
    result += ' type="importmap"';
  } else if (props.speculationrules) {
    result += ' type="speculationrules"';
  }
  return result;
}

function wrapJs(js, charset, isUrl, props) {
  if (!js) {
    return '';
  }
  if (isUrl) {
    return toBuffer('<script' + getScriptProps(props) + ' src="' + js + '"></script>', charset);
  }
  return Buffer.concat([SCRIPT_START, toBuffer(getScriptProps(props) + '>'), toBuffer(js, charset), SCRIPT_END]);
}

function wrapCss(css, charset, isUrl) {
  if (!css) {
    return '';
  }
  if (isUrl) {
    return toBuffer('<link rel="stylesheet" href="' + css + '" />', charset);
  }
  return Buffer.concat([STYLE_START, toBuffer(css, charset), STYLE_END]);
}

var MAX_LEN = 1024 * 1024 * 5;

exports.getLatestVersion =  function(registry, cb, field) {
  if (registry && typeof registry !== 'string') {
    var name = registry.moduleName;
    registry = registry.registry  ||
      (registry.installRegistry && registry.installRegistry[0]) ||
      'https://registry.npmjs.org';
    registry = registry.replace(/\/$/, '') + '/' + name;
  }
  if (!registry) {
    return cb();
  }
  request(
    {
      url: registry,
      maxLength: MAX_LEN,
      responseType: 'json'
    },
    function (_, body) {
      if (body) {
        if (isString(field)) {
          body = body[field];
        } else {
          body = body['dist-tags'];
          body = body && body['latest'];
        }
      }
      cb(body);
    }
  );
};

exports.getRegistry = function(pkg) {
  var registry = pkg.whistleConfig && pkg.whistleConfig.registry;
  return common.getRegistry(registry);
};
exports.isEmptyObject = common.isEmptyObject;
exports.isGroup = common.isGroup;
exports.addTrailerNames = common.addTrailerNames;
exports.removeIllegalTrailers = common.removeIllegalTrailers;
exports.isHead = common.isHead;
exports.hasBody = hasBody;

var ESTABLISHED_CTN =
  'HTTP/1.1 200 Connection Established\r\nProxy-Agent: ' +
  config.appName +
  '\r\n\r\n';
exports.setEstablished = function (socket) {
  socket.write(ESTABLISHED_CTN);
};

var PORT_RE = /:\d*$/;

exports.changePort = function(url, port) {
  var protocol = '';
  var index = url.indexOf('://');
  if (index !== -1) {
    index += 3;
    protocol = url.substring(0, index);
    url = url.substring(index);
  }
  index = url.indexOf('/');
  if (index != -1) {
    var host = url.substring(0, index);
    if (net.isIPv6(host)) {
      host = '[' + host + ']';
    } else {
      host = host.replace(PORT_RE, '');
    }
    url = host + ':' + port + url.substring(index);
  }
  return protocol + url;
};

function handleStatusCode(statusCode, headers) {
  if (statusCode == 401) {
    headers['www-authenticate'] = 'Basic realm=User Login';
  } else if (statusCode == 407) {
    headers['proxy-authenticate'] = 'Basic realm=User Login';
  }
  return headers;
}

exports.handleStatusCode = handleStatusCode;

function getStatusCode(statusCode) {
  statusCode |= 0;
  return statusCode < 100 || statusCode > 999 ? 0 : statusCode;
}

exports.getStatusCode = getStatusCode;

function compare(v1, v2) {
  return v1 == v2 ? 0 : v1 > v2 ? -1 : 1;
}

exports.compare = compare;

var scriptCache = {};
var VM_OPTIONS = {
  displayErrors: false,
  timeout: 72
};
var MAX_SCRIPT_SIZE = 1024 * 256;
var MAX_SCRIPT_CACHE_COUNT = 64;
var MIN_SCRIPT_CACHE_COUNT = 32;

function getScript(content) {
  content = content.trim();
  var len = content.length;
  if (!len || len > MAX_SCRIPT_SIZE) {
    return;
  }

  var script = scriptCache[content];
  delete scriptCache[content];

  var list = Object.keys(scriptCache);
  if (list.length > MAX_SCRIPT_CACHE_COUNT) {
    list = list
      .map(function (content) {
        var script = scriptCache[content];
        script.content = content;
        return script;
      })
      .sort(function (a, b) {
        return compare(a.time, b.time);
      })
      .splice(0, MIN_SCRIPT_CACHE_COUNT);

    scriptCache = {};
    list.forEach(function (script) {
      scriptCache[script.content] = {
        script: script.script,
        time: script.time
      };
    });
  }

  script = scriptCache[content] = script || {
    script: new vm.Script('(function(){\n' + content + '\n})()')
  };
  script.time = Date.now();

  return script.script;
}

var customConsole = {};
['fatal', 'error', 'warn', 'info', 'log', 'debug'].forEach(function (level) {
  customConsole[level] = logger[level];
});

exports.runInContext = function(script, context) {
  try {
    if (script = getScript(script)) {
      context = Object.assign({ console: Object.create(customConsole) }, context);
      script.runInNewContext(context, VM_OPTIONS);
    }
    return true;
  } catch (e) {
    logger.error(e);
  }
};

function checkWriterFile(file, callback, force) {
  if (force) {
    return callback(true);
  }
  getStat(file, function (err) {
    if (!err || err.code === 'ENOTDIR') {
      return callback();
    }
    if (err.code === 'ENOENT') {
      return callback(true);
    }
    callback(err);
  });
}

function getFileWriter(file, callback, force) {
  if (!file) {
    return callback();
  }
  if (END_RE.test(file)) {
    file = path.join(file, 'index.html');
  }
  if (!force && pendingFiles[file]) {
    return callback();
  }
  var execCb = function (writer) {
    delete pendingFiles[file];
    callback(writer);
  };
  pendingFiles[file] = 1;
  checkWriterFile(file, function (notExists) {
    if (!notExists) {
      return execCb();
    }
    fse.ensureFile(file, function (err) {
      if (err) {
        logger.error(err);
        return execCb();
      }
      execCb(fs.createWriteStream(file).on('error', logger.error));
    });
  },
    force
  );
}

function handleCallback(list, fn, callback) {
  if (!Array.isArray(list)) {
    list = [list];
  }
  var len = list.length;
  if (!len) {
    return callback();
  }
  var result = [];
  list.forEach(function(item, i) {
    fn(item, function(value) {
      result[i] = value;
      if (--len === 0) {
        callback.apply(null, result);
      }
    });
  });
}

exports.getFileWriters = function (files, callback, force) {
  handleCallback(files, function(file, cb) {
    getFileWriter(file, cb, force);
  }, callback);
};
exports.toBuffer = toBuffer;

function getErrorStack(err) {
  if (!err) {
    return '';
  }

  var stack;
  try {
    stack = err.stack;
  } catch (e) {}
  stack = stack || err.message || err;
  var result = [
    'From: ' + config.appName + '@' + config.version,
    'Node: ' + process.version,
    'Host: ' + hostname,
    'Date: ' + formatDate(),
    stack
  ];
  return result.join('\r\n');
}

exports.getErrorStack = getErrorStack;

function formatDate(now) {
  now = now || new Date();
  return now.toLocaleString();
}

exports.formatDate = formatDate;

var ORIG_REG_EXP = /^\/(.+)\/([igmu]{0,4})$/;
var FLAGS_RE = /[igmu]{2}/;

function isOriginalRegExp(regExp) {
  if (!ORIG_REG_EXP.test(regExp) || FLAGS_RE.test(regExp.$2)) {
    return false;
  }

  return true;
}
exports.isOriginalRegExp = isOriginalRegExp;

function toOriginalRegExp(regExp) {
  regExp = ORIG_REG_EXP.test(regExp);
  try {
    regExp = regExp && new RegExp(RegExp.$1, RegExp.$2);
  } catch (e) {
    regExp = null;
  }
  return regExp;
}
exports.toOriginalRegExp = toOriginalRegExp;

exports.emitError = function (obj, err) {
  if (obj) {
    obj.once('error', noop);
    obj.emit('error', err || new Error('Unknown'));
  }
};

exports.startWithList = function (buf, subBuf, start) {
  var len = subBuf.length;
  if (!len) {
    return false;
  }

  start = start || 0;
  for (var i = 0; i < len; i++) {
    if (buf[i + start] != subBuf[i]) {
      return false;
    }
  }

  return true;
};

exports.endWithList = function (buf, subBuf, end) {
  var subLen = subBuf.length;
  if (!subLen) {
    return false;
  }
  if (!(end >= 0)) {
    end = buf.length - 1;
  }

  for (var i = 0; i < subLen; i++) {
    if (subBuf[subLen - i - 1] != buf[end - i]) {
      return false;
    }
  }

  return true;
};

function isEnable(req, name) {
  return req.enable[name] && !req.disable[name];
}

exports.isEnable = isEnable;

exports.isDisable = function(req, name) {
  return req.disable[name] && !req.enable[name];
};

exports.formatUrl = common.formatUrl;

exports.isKeepClientId = function(req, proxyUrl) {
  if (isEnable(req, 'keepClientId')) {
    return true;
  }
  var disable = req.disable;
  if (disable.clientId || disable.clientID) {
    return false;
  }
  var enable = req.enable;
  return enable.clientId || enable.clientID || proxyUrl;
};

exports.getInternalHost = function (req, host) {
  if (isEnable(req, 'useLocalHost')) {
    return 'local.wproxy.org';
  }
  if (host && isEnable(req, 'useSafePort')) {
    var index = host.indexOf(':');
    if (index !== -1) {
      host = host.substring(0, index);
    }
    host += ':8899';
  }
  return host;
};

function isAuthCapture(req) {
  var e = req.enable || '';
  var d = req.disable || '';
  return (
    (e.authCapture || e.authIntercept) && !d.authCapture && !d.authIntercept
  );
}

exports.isAuthCapture = isAuthCapture;

exports.toRegExp = function(regExp, ignoreCase) {
  if (isRegExp(regExp)) {
    try {
      return new RegExp(RegExp.$1, ignoreCase ? 'i' : RegExp.$2);
    } catch (e) {}
  }
  return null;
};

var isString = common.isString;
var getFullUrl = common.getFullUrl;
exports.isString = isString;
exports.getFullUrl = getFullUrl;

function disableCSP(headers) {
  delete headers['content-security-policy'];
  delete headers['content-security-policy-report-only'];
  delete headers['x-content-security-policy'];
  delete headers['x-content-security-policy-report-only'];
  delete headers['x-webkit-csp'];
}

exports.disableCSP = disableCSP;

var interfaces = os.networkInterfaces();
var hostname = os.hostname();
var serverInfo;
var simpleHostname = '';
var cpus = os.cpus();
var addressList = [];
var usiTimer;
var clientIpMap = new Map();
var clientIpList;

exports.getClientIpList = function() {
  clientIpList = clientIpList || Array.from(clientIpMap.keys());
  return clientIpList;
};

exports.addClientIp = function(ip) {
  if (clientIpMap.has(ip)) {
    if (clientIpMap.size === 1) {
      return;
    }
    clientIpMap.delete(ip);
  }
  clientIpMap.set(ip, 1);
  clientIpList = null;
};

function updateServerInfo() {
  serverInfo = {ipv4: [], ipv6: []};
  Object.keys(interfaces).forEach(function(ifname) {
    interfaces[ifname].forEach(function (iface) {
      if (iface.internal) {
        return;
      }
      serverInfo[iface.family == 'IPv4' || iface.family === 4 ? 'ipv4' : 'ipv6'].push(iface.address);
    });
  });
}

function updateSysInfo() {
  clearTimeout(usiTimer);
  interfaces = os.networkInterfaces();
  updateServerInfo();
  hostname = os.hostname();
  addressList = [];
  common.walkInterfaces(function (info) {
    addressList.push(info.address.toLowerCase());
  });
  var excess = clientIpMap.size - 2000;
  if (excess > 0) {
    clientIpList = null;
    var iter = clientIpMap.keys();
    while (excess-- > 0) {
      clientIpMap.delete(iter.next().value);
    }
  }
  usiTimer = setTimeout(updateSysInfo, 36000);
}

updateSysInfo();
process.on('w2NetworkInterfacesChange', updateSysInfo);

if (isString(hostname)) {
  simpleHostname = hostname.replace(/[^\w.-]+/g, '').substring(0, 20);
  simpleHostname = simpleHostname ? simpleHostname + '.' : '';
}

function createHash(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

exports.createHash = createHash;

var clientId = [
  hostname,
  os.platform(),
  os.release(),
  os.arch(),
  cpus.length,
  cpus[0] && cpus[0].model,
  config.clientId
];
clientId = config.clientId =
  simpleHostname +
  crypto
    .createHmac('sha256', config.CLIENT_ID_HEADER)
    .update(clientId.join('\r\n'))
    .digest('base64');
config.runtimeId =
  simpleHostname +
  crypto
    .createHmac('sha256', config.CLIENT_ID_HEADER)
    .update(clientId + '\r\n' + Math.random() + '\r\n' + Date.now())
    .digest('base64') +
  '/' +
  config.port;
config.runtimeHeaders = { 'x-whistle-runtime-id': config.runtimeId };
config.pluginHeaders = { 'x-whistle-runtime-id': config.runtimeId };
config.pluginHeaders[INTERNAL_ID_HEADER] = INTERNAL_ID;
config.pluginHeaders[config.PLUGIN_HOOK_NAME_HEADER] = config.PLUGIN_HOOKS.UI;

exports.setClientId = function (
  headers,
  enable,
  disable,
  clientIp,
  isInternalProxy
) {
  if (disable && (disable.clientId || disable.clientID)) {
    return;
  }
  enable = enable || '';
  if (
    enable.clientId ||
    enable.clientID ||
    isInternalProxy
  ) {
    var id = getClientId(headers);
    if (
      (enable.multiClient || isInternalProxy) &&
      !enable.singleClient &&
      !disable.multiClient
    ) {
      if (headers[config.CLIENT_ID_HEADER]) {
        return;
      }
      if (!isLocalAddress(clientIp)) {
        id += '/' + clientIp;
      }
    }
    headers[config.CLIENT_ID_HEADER] = id;
  }
};

function getClientId(headers) {
  var id = headers[config.CLIENT_ID_HEADER];
  var idKey = config.cidKey;
  if (!idKey || (id && !config.overCidKey)) {
    return id || clientId;
  }
  return headers[idKey] || id || clientId;
}

exports.getClientId = getClientId;

exports.getUpdateUrl = common.getUpdateUrl;

exports.getTunnelKey = function (conf) {
  var tunnelKey = conf.tunnelKey || conf.tunnelKeys;
  if (isString(tunnelKey)) {
    tunnelKey = tunnelKey.toLowerCase().split(/[:,|]/);
    tunnelKey = tunnelKey.map(trim).filter(noop);
    return tunnelKey.slice(0, 10);
  }
};

function getComposerClientId(headers) {
  var clientId = headers[config.COMPOSER_CLIENT_ID_HEADER];
  if (clientId) {
    delete headers[config.COMPOSER_CLIENT_ID_HEADER];
    return clientId;
  }
}

exports.getComposerClientId = getComposerClientId;

exports.removeClientId = function (headers) {
  delete headers[config.CLIENT_ID_HEADER];
};

function getHostname() {
  return hostname;
}

exports.getServerInfo = function() {
  return serverInfo;
};
exports.hostname = getHostname;

function getProxyTunnelPath(req, isHttps) {
  var host = req._phost && req._proxyTunnel && req.headers.host;
  if (isString(host)) {
    return host.indexOf(':') !== -1 ? host : host + ':' + (isHttps ? 443 : 80);
  }
}
exports.getProxyTunnelPath = getProxyTunnelPath;

function isLocalAddress(address) {
  if (isLocalIp(address)) {
    return true;
  }
  address = address.toLowerCase();
  if (address[0] === '[') {
    address = address.slice(1, -1);
  }
  if (address == '0:0:0:0:0:0:0:1') {
    return true;
  }
  return localIpCache.get(address) || addressList.indexOf(address) !== -1;
}

exports.isLocalAddress = isLocalAddress;

function isLocalHost(host) {
  return host === 'localhost' || isLocalAddress(host);
}

exports.isLocalHost = isLocalHost;

function parseHost(host) {
  var index;
  if (host[0] === '[') {
    index = host.indexOf(']');
    return [host.substring(1, index), host.substring(index + 2)];
  }
  index = host.indexOf(':');
  if (index === -1 || host.indexOf(':', index + 1) !== -1) {
    return [host, ''];
  }
  return [host.substring(0, index), host.substring(index + 1)];
}

exports.parseHost = parseHost;

function compareUrl(url, fullUrl) {
  url = common.getAbsUrl(url, fullUrl);
  if (url === fullUrl) {
    return true;
  }
  try {
    return url === decodeURIComponent(fullUrl);
  } catch (e) {}
}

exports.compareUrl = compareUrl;

function getPath(url, noProtocol) {
  if (url) {
    url = common.getPureUrl(url);
    var index = noProtocol ? -1 : url.indexOf('://');
    url = index > -1 ? url.substring(index + 3) : url;
  }

  return url;
}

function getFilename(url) {
  if (typeof url == 'string' && (url = getPath(url).trim())) {
    var index = url.lastIndexOf('/');
    if (index != -1) {
      url = url.substring(index + 1);
    } else {
      url = null;
    }
  } else {
    url = null;
  }

  return url || 'index.html';
}

exports.getFilename = getFilename;

function disableReqCache(headers) {
  delete headers['if-modified-since'];
  delete headers['if-none-match'];
  delete headers['last-modified'];
  delete headers.etag;

  headers['pragma'] = 'no-cache';
  headers['cache-control'] = 'no-cache';
}

exports.disableReqCache = disableReqCache;

function disableResStore(headers) {
  headers['cache-control'] = 'no-store';
  headers['expires'] = new Date(Date.now() - 60000000).toGMTString();
  headers['pragma'] = 'no-cache';
  delete headers.tag;
}

exports.disableResStore = disableResStore;

function notNull(value) {
  return value != null;
}

var HTTP_PROTO_RE = /^(?:ws|http)s?:/;

function parsePathReplace(urlPath, params, delPaths) {
  if ((!params && !delPaths) || !HTTP_PROTO_RE.test(urlPath)) {
    return;
  }
  var index = urlPath.indexOf('://');
  if (index == -1) {
    return;
  }
  index = urlPath.indexOf('/', index + 3) + 1;
  if (!index) {
    return;
  }
  var curPath = urlPath.substring(index);
  params && Object.keys(params).forEach(function (pattern) {
    var value = params[pattern];
    value = value == null ? '' : value + '';
    if (isOriginalRegExp(pattern) && (pattern = toOriginalRegExp(pattern))) {
      curPath = curPath.replace(pattern, value);
    } else if (pattern) {
      curPath = curPath.split(pattern).join(value);
    }
  });
  if (curPath && delPaths) {
    var query = '';
    var qIdx = curPath.indexOf('?');
    if (qIdx !== -1) {
      query = curPath.substring(qIdx);
      curPath = curPath.substring(0, qIdx);
    }
    if (curPath) {
      if (delPaths.all) {
        delete delPaths.all;
        curPath = query;
      } else {
        curPath = curPath.split('/');
        var len = curPath.length;
        var last = delPaths.last;
        if (last) {
          delete delPaths.last;
          delPaths[len - 1] = 1;
        }
        Object.keys(delPaths).forEach(function (key) {
          key = +key;
          key = key < 0 ? len + key : key;
          if (key >= 0 && key < len) {
            curPath[key] = null;
          }
        });

        curPath = curPath.filter(notNull);
        if (last && curPath[curPath.length - 1]) {
          curPath.push('');
        }
        curPath = curPath.join('/');
      }
    }
    curPath += query;
  }
  var newUrl = urlPath.substring(0, index) + curPath;
  return newUrl === urlPath ? null : newUrl;
}

exports.parsePathReplace = parsePathReplace;

function wrapResponse(res, realUrl) {
  var newRes = common.createTransform();
  newRes.statusCode = res.statusCode;
  newRes.rawHeaderNames = res.rawHeaderNames;
  newRes.headers = lowerCaseify(res.headers);
  newRes.headers['x-server'] = config.appName;
  res.body != null &&
    newRes.push(Buffer.isBuffer(res.body) ? res.body : String(res.body));
  newRes.push(null);
  newRes.isCustomRes = true;
  newRes.realUrl = realUrl;
  return newRes;
}

exports.wrapResponse = wrapResponse;

function wrapGatewayError(body) {
  return wrapResponse({
    statusCode: 502,
    headers: {
      'content-type': 'text/html; charset=utf8'
    },
    body: body
      ? '<pre>\n' +
        encodeHtml(body) +
        '\n\n\n<a href="javascript:;" onclick="location.reload()"' +
        '>Reload this page</a>\n</pre>'
      : ''
  });
}

exports.wrapGatewayError = wrapGatewayError;

function sendStatusCodeError(cltRes, svrRes) {
  delete svrRes.headers['content-length'];
  cltRes.writeHead(502, svrRes.headers);
  cltRes.src(wrapGatewayError('Invalid status code: ' + svrRes.statusCode));
}
exports.sendStatusCodeError = sendStatusCodeError;
exports.getQueryValue = function (value) {
  if (value && typeof value === 'object') {
    try {
      return JSON.stringify(value) || '';
    } catch (e) {}
  }
  return value || '';
};

function parseInlineJSON(text, isValue) {
  if (!isValue || !common.noSpace(text)) {
    return;
  }
  return parseQuery(text, null, null, true);
}

function _parseJSON(data, resolveKeys) {
  if (typeof data === 'object') {
    return data;
  }
  if (!isString(data) || !(data = data.trim())) {
    return null;
  }
  return parsePureJSON(data, true) || common.parsePlainText(data, resolveKeys === true);
}

function parseJSON(data) {
  return _parseJSON(data);
}

function parsePureJSON(data, isValue) {
  return parseRawJson(data) || parseInlineJSON(data, isValue);
}

exports.parseJSON = parseJSON;

function trim(text) {
  return text && text.trim();
}

exports.trim = trim;
exports.lowerCaseify = lowerCaseify;

var QUERY_PARAM_RE = /^[^\\/]+=/;


function tryParseMatcher(text, rule) {
  var matcher = !text && removeProtocol(getMatcher(rule), true);
  if (!matcher || matcher.indexOf('=') === -1) {
    return;
  }
  return parseQuery(matcher, null, null, true);
}

exports.parseRuleJson = function(rules, callback, req) {
  handleCallback(rules, function(rule, cb) {
    readRuleList(rule, cb, true, null, null, req);
  }, callback);

};

function getTempFilePath(filePath, rule) {
  var root = rule.root;
  if (!root && common.TEMP_PATH_RE.test(filePath)) {
    rule._suffix = RegExp.$2;
    return path.join(common.TEMP_FILES_PATH, RegExp.$1);
  }
  return joinPath(root, decodePath(filePath));
}

function readRuleValue(rule, callback, checkUrl, needRawData, req) {
  if (!rule) {
    return callback();
  }
  if (rule.value) {
    return callback(removeProtocol(rule.value, true));
  }
  var filePath = getMatcherValue(rule);
  if (checkUrl && GEN_URL_RE.test(filePath)) {
    return callback(filePath);
  }
  var opts = pluginMgr.resolveKey(filePath, rule, req);
  var readFile;
  if (opts) {
    readFile = pluginMgr[needRawData ? 'requestBin' : 'requestText'];
    return readFile(opts, callback);
  }

  filePath = getTempFilePath(filePath, rule);
  if (!filePath) {
    return callback();
  }
  readFile = fileMgr[needRawData ? 'readFile' : 'readFileText'];
  readFile(filePath, callback);
}

function isGenUrl(value) {
  return typeof value === 'string' && GEN_URL_RE.test(value);
}

var CORS_RE = /^re[qs]Cors:\/\//;

function isDeep(result) {
  for (var i = 0, len = result.length; i < len; i++) {
    if (result[i] === true) {
      return true;
    }
  }
}

function indexOfQuote(matcher) {
  return matcher[0] === '"' ? matcher.indexOf('"=') : -1;
}

function getMatcherJson(rule, value) {
  var matcher = rule.rawMatcher;
  var eq = matcher.indexOf('=');
  if (eq === -1) {
    return;
  }
  var and = matcher.indexOf('&');
  if (and !== -1 && and > eq) {
    return;
  }
  matcher = removeProtocol(matcher, true);
  var len = matcher.length - 1;
  var first = matcher[0];
  var last = matcher[len];
  if (first === '{' && last === '}') {
    return;
  }
  var index;
  if (first === '(' && last === ')') {
    matcher = matcher.substring(1, len);
  } else {
    if (!QUERY_PARAM_RE.test(matcher)) {
      index = indexOfQuote(matcher);
      if (index === -1) {
        return;
      }
    } else if (first === '<' && last === '>') {
      matcher = matcher.substring(1, len);
    }
  }
  if (index == null) {
    index = indexOfQuote(matcher);
  }
  var hasQuote;
  if (index === -1) {
    index =  matcher.indexOf('=');
  } else {
    index += 1;
    hasQuote = true;
  }
  var key = matcher.substring(0, index);
  value = value || removeProtocol(getMatcher(rule), true);
  if (value.indexOf(key + '=')) {
    return;
  }
  var result = {};
  result[hasQuote ? key.substring(1, index - 1) : key] = value.substring(index + 1);
  return result;
}

function readRuleList(rule, callback, isJson, charset, isHtml, req) {
  if (!rule) {
    return callback();
  }
  var len = rule.list && rule.list.length;
  var isBin = protoMgr.isBinProtocol(rule.name);
  var needRawData = isBin && !isJson;
  if (!len) {
    if (isJson) {
      var val = removeProtocol(getMatcher(rule), true);
      val = val && val.trim();
      var json = getMatcherJson(rule, val) || parsePureJSON(val, QUERY_PARAM_RE.test(val));
      if (json) {
        return callback(json);
      }
    }
    return readRuleValue(
      rule,
      isJson
        ? function (value) {
          callback(tryParseMatcher(value, rule) || _parseJSON(value, RESOLVE_KEY_RE.test(rule.matcher)));
        }
        : callback,
        false,
        needRawData,
        req
    );
  }
  var result = [];
  var isJsHtml = isHtml && isBin === 2;
  var isCssHtml = isHtml && isBin === 3;
  var isRawList = rule.isRawList;
  var execCallback = function () {
    if (--len > 0) {
      return;
    }
    if (isJson) {
      var deepMerge = isDeep(result);
      result = result.map(function(text, i) {
        var item = rule.list[i];
        return tryParseMatcher(text, item) || _parseJSON(text, item && RESOLVE_KEY_RE.test(item.matcher));
      }).filter(noop);
      if (result.length > 1) {
        result.reverse();
        if (typeof result[0] !== 'object') {
          result[0] = {};
        }
        deepMerge && result.unshift(true);
        callback(extend.apply(null, result));
      } else {
        callback(result[0]);
      }
    } else if (isRawList) {
      callback(result);
    } else if (isHtml) {
      result = result.filter(noop);
      callback(result.length ? result : '');
    } else {
      callback(fileMgr.joinData(result, !isBin, charset));
    }
  };
  var isCors = CORS_RE.test(rule.matcher);
  var checkUrl = isJsHtml || isCssHtml;
  rule.list.forEach(function (r, i) {
    if (isJson) {
      var json = r.jsonObject;
      var value;
      if (json) {
        r.jsonObject = undefined;
      } else {
        value = removeProtocol(getMatcher(r), true);
        json = getMatcherJson(r, value);
      }
      if (json) {
        result[i] = json;
        return execCallback();
      }
      value = value && value.trim();
      if (value) {
        if (isCors) {
          if (GEN_URL_RE.test(value)) {
            json = { origin: value };
          } else if (value === '*') {
            json = { '*': '' };
          } else if (CORS_KEY_RE.test(value)) {
            json = { enable: true };
          }
        }
        json = json || parsePureJSON(value, QUERY_PARAM_RE.test(value));
        if (json) {
          result[i] = json;
          return execCallback();
        }
      }
    }
    readRuleValue(
      r,
      function (value) {
        if (isHtml && value) {
          var props = r.lineProps;
          if (checkUrl) {
            var isUrl = isGenUrl(value);
            var wrap = isJsHtml ? wrapJs : wrapCss;
            value = wrap(isUrl ? value.trim() : value, charset, isUrl, props);
          } else {
            value = toBuffer(value, charset);
          }
          var strictHtml = props.strictHtml;
          var safeHtml = props.safeHtml;
          if (strictHtml || safeHtml) {
            value._strictHtml = strictHtml;
            value._safeHtml = safeHtml;
            r.lineStrict = strictHtml;
            r.lineSafe = safeHtml;
          }
        }
        result[i] = value;
        execCallback();
      },
      checkUrl,
      needRawData,
      req
    );
  });
}

exports.getRuleValue = function(rules, callback, noBody, charset, isHtml, req) {
  if (noBody || !rules) {
    return callback();
  }
  handleCallback(rules, function(rule, cb) {
    readRuleList(rule, cb, false, charset, isHtml, req);
  }, callback);
};

function decodePath(path) {
  path = getPath(path, true);
  try {
    return decodeURIComponent(path);
  } catch (e) {
    logger.error(e);
  }

  try {
    return qs.unescape(path);
  } catch (e) {
    logger.error(e);
  }

  return path;
}

exports.getRuleFiles = function(rule, req) {
  if (rule.key) {
    return [];
  }
  var files = rule.files || [getPath(getUrl(rule))];
  var rawFiles = rule.rawFiles || files;
  var result = [];
  files.forEach(function (file, i) {
    var opts = pluginMgr.resolveKey(rawFiles[i], rule, req);
    if (opts) {
      result.push(opts);
    } else if (file = getTempFilePath(file, rule)) {
      file = fileMgr.convertSlash(file);
      if (END_SLASH_RE.test(file)) {
        result.push(file.slice(0, -1));
        result.push(file + 'index.html');
      } else {
        result.push(file);
      }
    } else {
      result.push(file);
    }
  });
  return result;
};

exports.getWriteFilePath = function(rule) {
  var filePath = getPath(getUrl(rule));
  return filePath && joinPath(rule.root, decodePath(filePath));
};

function getUrl(rule) {
  return common.trimUrl(rule && (common.getInlineRuleValue(rule) || rule.url));
}

exports.rule = {
  getMatcher: getMatcher,
  getUrl: getUrl
};

exports.getUrlValue = function(rule) {
  rule = getUrl(rule);
  return rule && removeProtocol(rule, true);
};

function _getRawType(type) {
  return typeof type === 'string' ? type.split(';')[0].trim().toLowerCase() : '';
}

exports.trimType = _getRawType;

function getRawType(data) {
  return _getRawType(data.headers && data.headers['content-type']);
}

exports.getRawType = getRawType;

function getContentType(type) {
  if (type && typeof type != 'string') {
    type = type['content-type'] || type.contentType;
  }
  type = _getRawType(type);
  if (!type) {
    return;
  }
  if (type.indexOf('image/') != -1) {
    return 'IMG';
  }
  if (type.indexOf('javascript') != -1) {
    return 'JS';
  }

  if (type.indexOf('css') != -1) {
    return 'CSS';
  }

  if (type.indexOf('html') != -1) {
    return 'HTML';
  }

  if (type.indexOf('json') != -1) {
    return 'JSON';
  }

  if (type.indexOf('xml') != -1) {
    return 'XML';
  }

  if (type.indexOf('text/') != -1) {
    return 'TEXT';
  }
}

exports.getContentType = getContentType;

function isText(type) {
  type = type && getContentType(type);
  return type && type !== 'IMG';
}

exports.isText = isText;

function supportsEncoding(ae) {
  return ae == 'gzip' || ae === 'br' || (supportsZstd && ae === 'zstd');
}

exports.supportHtmlTransform = function (res, req) {
  var headers = res.headers;
  if (getContentType(headers) != 'HTML' || !hasBody(res, req)) {
    return false;
  }

  var ce = getContentEncoding(headers);
  //chrome新增了sdch压缩算法，对此类响应无法解码，deflate无法区分deflate还是deflateRaw
  return !ce || supportsEncoding(ce);
};

exports.getEnableEncoding = function(enable) {
  if (!enable) {
    return;
  }
  if (enable.zstd) {
    return supportsZstd ? 'zstd' : null;
  }
  if (enable.br) {
    return 'br';
  }
  if (enable.gzip) {
    return 'gzip';
  }
  if (enable.deflate) {
    return 'deflate';
  }
};

function removeUnsupportsHeaders(headers) {
  // 只保留支持的zip格式：gzip、br、zstd
  // deflate 无法区分 deflate 和 deflateRaw，故不保留
  // 如何响应头强制设置为 deflate，则按 deflate 处理
  var accept = toLowerCase(headers && headers['accept-encoding']);
  if (!accept) {
    return;
  }
  if (config.noGzip) {
    delete headers['accept-encoding'];
    return;
  }
  var list = accept.split(',');
  var acceptEncoding = [];
  for (var i = 0, len = list.length; i < len; i++) {
    var ae = list[i].trim();
    if (ae && supportsEncoding(ae)) {
      acceptEncoding.push(ae);
    }
  }

  if ((acceptEncoding = acceptEncoding.join(', '))) {
    headers['accept-encoding'] = acceptEncoding;
  }
}

exports.removeUnsupportsHeaders = removeUnsupportsHeaders;

function getConnectionOptions(value) {
  return typeof value === 'string' ? value.toLowerCase().trim().split(/\s*,\s*/) : [];
}

function preserveReqHeaderLines(headers, rawHeaders, rawNames, overrides, isH2) {
  if (!Array.isArray(rawHeaders)) {
    return;
  }
  var connectionOptions = getConnectionOptions(headers[(rawNames && rawNames.connection) || 'connection']);
  var values = Object.create(null);
  for (var i = 0; i < rawHeaders.length; i += 2) {
    var name = rawHeaders[i].toLowerCase();
    if (name[0] === ':' || CONNECTION_HEADER_RE.test(name) ||
      connectionOptions.indexOf(name) !== -1 || (overrides && name in overrides) ||
      (isH2 && H2_SINGLE_VALUE_HEADERS.has(name))) {
      continue;
    }
    var key = ((rawNames && rawNames[name]) || name).trim();
    var value = headers[key];
    if (typeof value === 'string' && value.indexOf(', ') !== -1) {
      (values[key] || (values[key] = [])).push(rawHeaders[i + 1]);
    }
  }
  Object.keys(values).forEach(function (key) {
    var lines = values[key];
    // Restore only duplicate values that still match the normalized header.
    if (lines.length > 1 && lines.join(', ') === headers[key]) {
      headers[key] = lines;
    }
  });
}

exports.preserveReqHeaderLines = preserveReqHeaderLines;

function getZipStream(headers) {
  switch (getContentEncoding(headers)) {
  case 'gzip':
    return zlib.createGzip();
  case 'br':
    return zlib.createBrotliCompress();
  case 'deflate':
    return zlib.createDeflate();
  case 'zstd':
    return supportsZstd && zlib.createZstdCompress();
  }
}

exports.isZip = function(encoding, chunk) {
  if (encoding === 'gzip') {
    return chunk[0] === 31 && (chunk[1] == null || chunk[1] === 139);
  }
  if (encoding === 'br') {
    return true;
  }
  // zstd frame magic: 0x28 B5 2F FD
  if (encoding === 'zstd') {
    return supportsZstd;
  }
  return encoding === 'deflate';
};



exports.getZipStream = getZipStream;

exports.isWhistleTransformData = function (obj) {
  if (!obj) {
    return false;
  }
  return obj.speed > 0 || obj.delay > 0 || obj.top || obj.body || obj.bottom;
};

function getPipeIconvStream(headers) {
  var pipeStream = new PipeStream();
  var charset = getCharset(headers['content-type']);

  if (charset) {
    pipeStream.addHead(iconv.decodeStream(charset));
    pipeStream.addTail(iconv.encodeStream(charset));
  } else {
    pipeStream.addHead(function (res, next) {
      var buf = [];
      var len = 0;
      var resolveCharset = function(chunk) {
        if (chunk) {
          len += chunk.length;
          buf.push(chunk);
          if (len < 25600) {
            return;
          }
        }
        res.removeListener('data', resolveCharset);
        res.removeListener('end', resolveCharset);
        buf = buf.length > 1 ? Buffer.concat(buf, len) : buf[0];
        if (!buf) {
          return next(res);
        }
        charset = isUtf8(buf) ? 'utf8' : 'GB18030';
        var decoder = iconv.decodeStream(charset);
        decoder.write(buf);
        next(res.pipe(decoder));
        buf = null;
      };

      res.on('data', resolveCharset);
      onReadEnd(res, resolveCharset);
    });

    pipeStream.addTail(function (src, next) {
      next(charset ? src.pipe(iconv.encodeStream(charset)) : src);
    });
  }

  return pipeStream;
}

exports.getPipeIconvStream = getPipeIconvStream;

function getClientIpFH(headers, name) {
  var val = headers[name];
  if (!isString(val)) {
    return '';
  }
  var index = val.indexOf(',');
  if (index !== -1) {
    val = val.substring(0, index);
  }
  val = removeIPV6Prefix(val.trim());
  return net.isIP(val) && !isLocalAddress(val) ? val : '';
}

function getForwardedFor(headers) {
  var ip = getClientIpFH(headers, clientIpKey);
  var cipKey = config.cipKey;
  if (cipKey && (!ip || config.overCipKey)) {
    ip = getClientIpFH(headers, cipKey) || ip;
  }
  return ip;
}
exports.getForwardedFor = getForwardedFor;

function getClientIp(req, ip) {
  ip = ip || getForwardedFor(req.headers || {}) || getRemoteAddr(req);
  return isLocalIp(ip) ? LOCALHOST : ip;
}

exports.getClientIp = getClientIp;


function getClientPort(req) {
  return common.getClientPort(req, config);
}

exports.getClientPort = getClientPort;

exports.removeIPV6Prefix = removeIPV6Prefix;

exports.isUrlEncoded = common.isUrlEncoded;

function isJSONContent(req) {
  if (!hasRequestBody(req)) {
    return false;
  }
  return getContentType(req.headers) === 'JSON';
}

exports.isJSONContent = isJSONContent;

function isProxyPort(proxyPort) {
  return (
    proxyPort == config.port ||
    proxyPort == config.httpsPort ||
    proxyPort == config.httpPort ||
    proxyPort == config.socksPort ||
    proxyPort == config.realPort
  );
}

exports.isProxyPort = isProxyPort;

exports.isLocalPHost = function(req, isHttps) {
  var phost = req._phost;
  var hostname = phost && phost.hostname;
  if (!hostname || !isProxyPort(phost.port || (isHttps ? 443 : 80))) {
    return false;
  }
  return isLocalHost(hostname);
};

var MULTIPART_RE = /multipart/i;
function isMultipart(req) {
  return MULTIPART_RE.test(req.headers['content-type']);
}

exports.isMultipart = isMultipart;

function getQueryString(url) {
  var index = url.indexOf('?');
  return index == -1 ? '' : url.substring(index + 1);
}

exports.getQueryString = getQueryString;

function replaceQueryString(query, replaceQuery, delProps) {
  if (replaceQuery && typeof replaceQuery != 'string') {
    replaceQuery = qs.stringify(replaceQuery);
  }
  if (delProps ? (!query && !replaceQuery) : (!query || !replaceQuery)) {
    return replaceQuery || query;
  }

  var queryList = [];
  var params = {};
  var curParams = {};
  var name, value;
  var parseKey = function (item) {
    var index = item.indexOf('=');
    if (index == -1) {
      name = item;
      value = '';
    } else {
      name = item.substring(0, index);
      value = item.substring(index + 1);
    }
  };
  var addValue = function(obj) {
    var curVal = obj[name];
    if (Array.isArray(curVal)) {
      curVal.push(value);
    } else if (curVal != null) {
      curVal = [curVal, value];
    }
    obj[name] = curVal || value;
  };
  if (replaceQuery) {
    replaceQuery = replaceQuery.split('&').map(function(item) {
      parseKey(item);
      if (!delProps || !delProps[name]) {
        addValue(params);
      }
    });
  }
  if (query) {
    query.split('&').map(function(item) {
      parseKey(item);
      if ((!delProps || !delProps[name]) && params[name] == null) {
        addValue(curParams);
      }
    });
  }
  extend(curParams, params);

  Object.keys(curParams).forEach(function(key) {
    var val = curParams[key];
    if (Array.isArray(val)) {
      val.forEach(function(v) {
        queryList.push(key + '=' + v);
      });
    } else {
      queryList.push(key + '=' + val);
    }
  });

  return queryList.join('&');
}

exports.replaceQueryString = replaceQueryString;

exports.replaceUrlQueryString = function(url, queryString) {
  if (!queryString) {
    return url;
  }
  url = url || '';
  var hashIndex = url.indexOf('#');
  var hashString = '';
  if (hashIndex != -1) {
    hashString = url.substring(hashIndex);
    url = url.substring(0, hashIndex);
  }
  queryString = replaceQueryString(getQueryString(url), queryString);

  return (
    url.replace(/\?.*$/, '') +
    (queryString ? '?' + queryString : '') +
    hashString
  );
};

function setHeaders(data, obj) {
  if (!data.headers) {
    data.headers = {};
  }
  Object.keys(obj).forEach(function (key) {
    data.headers[key] = obj[key];
  });
  return data;
}

exports.setHeaders = setHeaders;

function setHeader(data, name, value) {
  if (!data.headers) {
    data.headers = {};
  }
  data.headers[name] = value;
  return data;
}

exports.setHeader = setHeader;

function joinPath(root, dir) {
  if (common.existsUpPath(dir)) {
    return;
  }
  if (!root) {
    return dir;
  }
  var fullPath = path.resolve(root, dir);
  var slash = END_SLASH_RE.exec(dir || root);
  return slash && !END_SLASH_RE.test(fullPath) ? fullPath + slash[0] : fullPath;
}

exports.joinPath = joinPath;

function parseRuleProps(list, result) {
  result = result || {};
  if (list) {
    list.forEach(function(rule) {
      if (rule = getMatcherValue(rule)) {
        common.parseProps(rule).forEach(function (action) {
          result[action] = true;
        });
      }
    });
  }
  return result;
}

exports.parseRuleProps = parseRuleProps;

exports.parseLineProps = function (str) {
  str = str && removeProtocol(str, true);
  if (!str) {
    return;
  }
  var result = {};
  str.split(SEP_RE).forEach(function (action) {
    if (action) {
      result[action] = true;
    }
  });
  return result;
};

function resolveIgnore(ignore) {
  var keys = Object.keys(ignore);
  var exclude = {};
  var ignoreAll, disableIgnoreAll;
  ignore = {};
  keys.forEach(function (name) {
    if (name.indexOf('ignore.') === 0 || name.indexOf('ignore:') === 0) {
      exclude[name.substring(7)] = 1;
      return;
    }
    if (name.indexOf('-') === 0 || name.indexOf('!') === 0) {
      name = name.substring(1);
      if (name === '*') {
        disableIgnoreAll = true;
      } else {
        exclude[name] = 1;
      }
      return;
    }
    name = name.replace('ignore|', '');
    if (name === 'filter' || name === 'ignore') {
      return;
    }
    if (
      name === 'allRules' ||
      name === 'allProtocols' ||
      name === 'All' ||
      name === '*'
    ) {
      ignoreAll = true;
      return;
    }
    ignore[aliasProtocols[name] || name] = 1;
  });
  if (ignoreAll && !disableIgnoreAll) {
    protocols.forEach(function (name) {
      ignore[name] = 1;
    });
    keys = protocols;
  } else {
    keys = Object.keys(ignore);
  }
  keys.forEach(function (name) {
    if (exclude[name]) {
      delete ignore[name];
    }
  });
  return {
    ignoreAll: ignoreAll,
    exclude: exclude,
    ignore: ignore
  };
}

function resolveFilter(ignore, filter) {
  filter = filter || {};
  var result = resolveIgnore(ignore);
  ignore = result.ignore;
  Object.keys(ignore).forEach(function (name) {
    if (protocols.indexOf(name) === -1) {
      filter['ignore|' + name] = true;
    } else {
      filter[name] = true;
    }
  });
  Object.keys(result.exclude).forEach(function (name) {
    filter['ignore:' + name] = 1;
  });
  if (result.ignoreAll) {
    filter.allRules = 1;
  }
  return filter;
}

exports.resolveFilter = resolveFilter;

exports.isIgnored = function (filter, name) {
  return (
    !filter['ignore:' + name] && (filter[name] || filter['ignore|' + name])
  );
};

function exactIgnore(filter, rule) {
  if (filter['ignore|' + 'pattern=' + rule.rawPattern]) {
    return true;
  }
  if (filter['ignore|' + 'matcher=' + rule.matcher]) {
    return true;
  }
  return filter['ignore|' + 'matcher=' + rule.rawMatcher];
}

exports.exactIgnore = exactIgnore;

function notSkip(props, name) {
  return props['-' + name] || props['!' + name];
}

exports.checkSkip = function(skip, rule, curUrl) {
  if (skip['*'] && !notSkip(skip, '*')) {
    return true;
  }
  var proto = getProtocolName(rule.url || rule.matcher) || getProtocolName(curUrl);
  var name = rule.name;
  if ((skip[name] || skip[proto]) && !notSkip(skip, name) && !notSkip(skip, proto)) {
    return true;
  }
  return false;
};

function resolveRuleProps(rule, result) {
  return parseRuleProps(rule && rule.list, result);
}

var PLUGIN_RE = /^(?:plugin|whistle)\.[a-z\d_\-]+$/;
var enableRules = ['https', 'intercept', 'capture', 'hide'];

function ignorePlugins(rules, name, exclude) {
  var isPlugin = name === 'plugin';
  if (!isPlugin && !PLUGIN_RE.test(name)) {
    return;
  }
  if (rules.plugin) {
    var list = rules.plugin.list;
    for (var i = list.length - 1; i >= 0; i--) {
      var pName = getProtocolName(list[i].matcher);
      if ((isPlugin || name === pName) && !exclude[pName]) {
        list.splice(i, 1);
      }
    }
    if (!list.length) {
      delete rules.plugin;
    }
  }
  return true;
}

function getProtocolName(url) {
  return PROTO_NAME_RE.test(url) ? RegExp.$1 : '';
}

function ignoreForwardRule(rules, name, exclude) {
  var isRule = name === 'rule';
  if (!isRule && rules[name]) {
    return;
  }
  if (rules.rule) {
    var pName = getProtocolName(rules.rule.url);
    if ((isRule || name === pName) && !exclude[pName]) {
      delete rules.rule;
    }
  }
  return true;
}

function ignoreProxy(rules, name, exclude) {
  if (!rules.proxy) {
    return;
  }
  if (name === 'proxy') {
    delete rules.proxy;
    return true;
  }
  if (!PROXY_RE.test(name)) {
    return;
  }
  var pName = getProtocolName(rules.proxy.url);
  var realName = aliasProtocols[name] || name;
  var realPName = aliasProtocols[pName] || pName;
  if (realName === realPName && !exclude[pName] && !exclude[realPName]) {
    delete rules.proxy;
  }
  return true;
}

var EXACT_IGNORE_RE = /^(?:pattern|matcher)=./;

function ignoreRules(rules, ignore, isResRules) {
  var result = resolveIgnore(ignore);
  var ignoreAll = result.ignoreAll;
  var exclude = result.exclude;
  ignore = result.ignore;
  var keys = Object.keys(ignoreAll ? rules : ignore);
  var filter;
  keys.forEach(function (name) {
    if (EXACT_IGNORE_RE.test(name)) {
      filter = filter || {};
      filter['ignore|' + name] = true;
    }
    if (name === 'filter' || name === 'ignore' || exclude[name]) {
      return;
    }
    if (!isResRules || resProtocols.indexOf(name) !== -1) {
      if (
        ignorePlugins(rules, name, exclude) ||
        ignoreProxy(rules, name, exclude) ||
        ignoreForwardRule(rules, name, exclude)
      ) {
        return;
      }
      delete rules[name];
    }
  });
  if (filter) {
    Object.keys(rules).forEach(function(name) {
      var rule = rules[name];
      var list = rule.list;
      var matched = exactIgnore(filter, rule);
      if (list) {
        list = list.filter(function(r) {
          return !exactIgnore(filter, r);
        });
        if (!list.length) {
          delete rules[name];
        } else {
          if (matched) {
            rule = extend({}, list[0]);
            rules[name] = rule;
          }
          rule.list = list;
        }
      } else if (matched) {
        delete rules[name];
      }
    });
  }
}

exports.ignoreRules = ignoreRules;

function filterRepeatPlugin(rule) {
  if (rule.name !== 'plugin') {
    return;
  }
  var exists = {};
  rule.list = rule.list.filter(function (p) {
    var protocol = p.matcher.substring(
      p.matcher.indexOf('.'),
      p.matcher.indexOf(':')
    );
    if (!exists[protocol]) {
      exists[protocol] = 1;
      return true;
    }
    return false;
  });
}

exports.filterRepeatPlugin = filterRepeatPlugin;

function isImportant(rule) {
  return rule && rule.lineProps.important;
}

exports.isImportant = isImportant;

function mergeRule(curRule, newRule) {
  if (!curRule|| !newRule) {
    return curRule || newRule;
  }
  if (!curRule.list) {
    return isImportant(curRule) && !isImportant(newRule) ? curRule : newRule;
  }
  var list = newRule.list.concat(curRule.list);
  if (isImportant(curRule)) {
    var importants = [];
    var normals = [];
    for (var i = 0, len = list.length; i < len; i++) {
      var rule = list[i];
      if (isImportant(rule)) {
        importants.push(rule);
      } else {
        normals.push(rule);
      }
    }
    list = importants.concat(normals);
  }
  curRule.list = list;
  filterRepeatPlugin(curRule);
  return curRule;
}

function mergeRules(req, add, isResRules) {
  var origin = req.rules;
  var origAdd = add;
  add = add || {};
  var merge = function (protocol) {
    var rule = mergeRule(origin[protocol], add[protocol]);
    if (rule) {
      origin[protocol] = rule;
    }
  };
  if (origAdd) {
    if (isResRules) {
      resProtocols.forEach(merge);
    } else {
      Object.keys(origAdd).forEach(merge);
    }
  }

  req['delete'] = resolveRuleProps(origin['delete'], req['delete']);
  req._filters = resolveRuleProps(origin.filter, req._filters);
  req.disable = resolveRuleProps(origin.disable, req.disable);
  req.ignore = resolveRuleProps(origin.ignore, req.ignore);
  req.enable = resolveRuleProps(origin.enable, req.enable);
  enableRules.forEach(function (rule) {
    if (req.enable[rule]) {
      req._filters[rule] = true;
    }
  });
  ignoreRules(origin, extend(req.ignore, req._filters), isResRules);
  return add;
}

exports.mergeRules = mergeRules;

function parseHeaderReplace(rule) {
  var list = rule && rule.list;
  if (!list) {
    return '';
  }
  var result = '';
  list.forEach(function (item) {
    var obj = parseJSON(getMatcherValue(item));
    var prop, name;
    obj &&
      Object.keys(obj).forEach(function (key) {
        var value = obj[key];
        if (!key.indexOf('req.') || !key.indexOf('reqH.')) {
          prop = 'req';
          name = null;
        } else if (!key.indexOf('res.') || !key.indexOf('resH.')) {
          prop = 'res';
          name = null;
        } else if (!key.indexOf('trailer.')) {
          prop = 'trailer';
          name = null;
        } else if (!prop) {
          return;
        }
        result = result || {};
        var index = key.indexOf(':');
        name = name || key.substring(key.indexOf('.') + 1, index).trim();
        if (!name) {
          return;
        }
        key = key.substring(index + 1);
        var pattern = toOriginalRegExp(key);
        var opList = result[prop];
        var op = {
          regExp: pattern,
          name: name.toLowerCase(),
          key: key,
          value: value
        };
        if (opList) {
          opList.push(op);
        } else {
          result[prop] = opList = [op];
        }
      });
  });
  return result;
}

exports.parseHeaderReplace = parseHeaderReplace;

function replaceHeader(str, regExp, key, value) {
  if (str == null || str === '') {
    return str;
  }
  str = String(str);
  if (!regExp || !SUB_MATCH_RE.test(value)) {
    if (regExp) {
      return str.replace(regExp, value);
    }
    return key ? str.split(key).join(value) : str;
  }
  return str.replace(regExp, function () {
    return replacePattern(value, arguments);
  });
}

function handleHeaderReplace(headers, opList) {
  opList &&
    opList.forEach(function (item) {
      var header = headers[item.name];
      if (header == null || header === '') {
        return;
      }
      var regExp = item.regExp;
      var key = item.key;
      var value = item.value;
      if (Array.isArray(header)) {
        headers[item.name] = header.map(function (str) {
          return replaceHeader(str, regExp, key, value);
        });
      } else {
        headers[item.name] = replaceHeader(header, regExp, key, value);
      }
    });
}

exports.handleHeaderReplace = handleHeaderReplace;

var HTML_RE = /html/i;

function addClientInfo(req) {
  var headers = req.headers;
  headers[clientIpKey] = req.clientIp || getClientIp(req);
  headers[common.CLIENT_PORT_HEADER] = req.clientPort || getClientPort(req);
  headers['x-whistle-remote-address'] = req._remoteAddr || getRemoteAddr(req);
  headers['x-whistle-remote-port'] = req._remotePort || getRemotePort(req);
}

exports.addClientInfo = addClientInfo;

exports.transformReq = function(req, res, port, host, html) {
  var options = common.getReqOptions(req, port, host);
  var headers = req.headers;
  addClientInfo(req);
  options.hostname = null;
  html && removeUnsupportsHeaders(headers);
  var destroyed;
  var abort = function () {
    if (!destroyed) {
      destroyed = true;
      client.destroy();
    }
  };
  var client = http.request(options, function (_res) {
    var resHeaders = _res.headers;
    var origin =
      !resHeaders['access-control-allow-origin'] && req.headers.origin;
    if (origin) {
      resHeaders['access-control-allow-origin'] = origin;
      resHeaders['access-control-allow-credentials'] = true;
    }
    if (getStatusCode(_res.statusCode)) {
      var type = resHeaders['content-type'];
      if (html && (!type || HTML_RE.test(type)) && hasBody(_res)) {
        var unzip = getUnzipStream(resHeaders);
        var zip = getZipStream(resHeaders);
        delete resHeaders['content-length'];
        res.writeHead(_res.statusCode, resHeaders);
        if (unzip && zip) {
          unzip.on('error', abort);
          zip.on('error', abort);
          zip.write(html);
          _res.pipe(unzip).pipe(zip).pipe(res);
        } else {
          res.write(html);
          _res.pipe(res);
        }
      } else {
        res.writeHead(_res.statusCode, resHeaders);
        _res.pipe(res);
      }
    } else {
      sendStatusCodeError(res, _res);
    }
  });
  req.on('error', abort);
  res.on('error', abort);
  res.once('close', abort);
  client.on('error', function (err) {
    abort();
    res.emit('error', err);
  });
  req.pipe(client);
  return client;
};

function hasHeaderRules(headers) {
  return (
    headers['x-whistle-rule-key'] ||
    headers['x-whistle-rule-value'] ||
    headers['x-whistle-rule-host']
  );
}

function checkIfAddInterceptPolicy(proxyHeaders, headers) {
  if (hasHeaderRules(headers)) {
    proxyHeaders['x-whistle-policy'] = 'intercept';
    return true;
  }
}

exports.checkIfAddInterceptPolicy = checkIfAddInterceptPolicy;

function getCgiUrl(url) {
  if (!isString(url) || !(url = url.trim())) {
    return;
  }
  if (url[0] === '.' && url[1] === '/') {
    url = url.substring(2);
  } else {
    url = url[0] === '/' ? url.substring(1) : url;
  }
  return url.substring(0, 10240);
}
exports.getCgiUrl = getCgiUrl;

exports.getInstallRegistry = function(registry) {
  if (Array.isArray(registry)) {
    var result;
    registry.slice(0, 3).forEach(function (reg) {
      reg = common.getRegistry(reg);
      if (reg) {
        result = result || [];
        result.push(reg);
      }
    });
    return result;
  }
  registry = common.getRegistry(registry);
  return registry && [registry];
};

exports.getCustomTab = function (tab, pluginName) {
  if (!tab || !isString(tab.name)) {
    return;
  }
  var name = tab.name.trim();
  var page = getPage(tab.page || tab.action);
  if (!name || !page || page.indexOf('#') !== -1) {
    return;
  }
  return {
    action: 'plugin.' + pluginName + '/' + page,
    name: name.substring(0, 32),
    icon: getCgiUrl(tab.icon || tab.iconUrl)
  };
};

function checkStyle(style) {
  if (!style || style > 0) {
    return style;
  }
  if (typeof style !== 'string') {
    return;
  }
  return style.substring(0, 32);
}

exports.getPluginModal = function(conf) {
  var modal = conf.openInModal || conf.openInDialog;
  if (!modal) {
    return;
  }
  var result;
  var width = checkStyle(modal.width);
  var height = checkStyle(modal.height);
  if (width) {
    result = { width: width };
  }
  if (height) {
    result = result || {};
    result.height = height;
  }
  return result || 1;
};

function getString(str) {
  return isString(str) ? str.trim() : '';
}

exports.getString = getString;

var HTML_PAGE_RE = /\.html?$/i;

function getPage(page) {
  page = getCgiUrl(page);
  return !page || page.length > 128 || !HTML_PAGE_RE.test(page) ? null : page;
}

exports.getPluginMenu = function (menus, pluginName) {
  if (!Array.isArray(menus)) {
    return;
  }
  var len = menus.length;
  var count = 5;
  var map = {};
  var result, menu, name, page;
  for (var i = 0; i < len; i++) {
    if (
      (menu = menus[i]) &&
      (name = getString(menu.name)) &&
      !map[name] &&
      (page = getPage(menu.page || menu.action)) &&
      page.indexOf('#') === -1
    ) {
      result = result || [];
      map[name] = 1;
      var pattern = menu.urlPattern;
      result.push({
        name: name.substring(0, 20),
        action: 'plugin.' + pluginName + '/' + page,
        required: menu.required ? true : undefined,
        requiredTreeNode: menu.requiredTreeNode ? true : undefined,
        urlPattern: isRegExp(pattern) && pattern.length < 256 ? pattern : undefined
      });
      if (--count === 0) {
        return result;
      }
    }
  }
  return result;
};

exports.getNetworkColumn = function(conf) {
  var column = conf.networkColumn;
  var title = column && (column.title || column.name);
  var key = title && column.key;
  if (!isString(title) || !isString(key)) {
    return;
  }
  return {
    title: title.substring(0, 16),
    key: key.substring(0, 72),
    iconKey: isString(column.iconKey) ? column.iconKey.substring(0, 72) : undefined,
    showTitle: (column.showTips || column.showTitle) ? 1 : undefined,
    width: Math.min(360, Math.max(parseInt(column.width) || 120, 70))
  };
};

exports.getWebWorker = function(conf) {
  var webWorker = conf.webWorker;
  if (!isString(webWorker)) {
    return;
  }
  webWorker = toRelPath(webWorker);
  return webWorker && webWorker.length <= 120 ? webWorker : undefined;
};

var MAX_HINT_LEN = 512;
var MAX_VAR_LEN = 100;

function getHintList(conf, isVar) {
  var hintList = conf.hintList;
  if (!Array.isArray(hintList) || !hintList.length) {
    return;
  }
  var result;
  var maxLen = isVar ? MAX_VAR_LEN : MAX_HINT_LEN;
  hintList.forEach(function (hint) {
    if (typeof hint === 'string') {
      if (hint.length <= maxLen) {
        result = result || [];
        result.push(hint);
      }
    } else if (hint) {
      var text = hint.text || hint.value;
      text = typeof text === 'string' ? text.trim() : '';
      if (!text) {
        return;
      }
      var help = hint.help;
      var isKey = hint.isKey ? 1 : undefined;
      var displayText = hint.display || hint.displayText || hint.label;
      if (typeof help !== 'string') {
        help = '';
      }
      if (typeof displayText !== 'string') {
        displayText = '';
      }
      result = result || [];
      if (!isKey && !help && !displayText) {
        result.push(text);
      } else {
        result.push({
          isKey: isKey,
          text: text,
          help: help.trim(),
          displayText: displayText
        });
      }
    }
  });
  return result;
}

exports.getHintList = getHintList;

var HINT_SUFFIX_RE = /^[.=][^\s]*$/;

exports.getPluginVarsConf = function (conf) {
  var pluginVars = conf.pluginVars;
  if (!pluginVars) {
    return;
  }
  var varHintList = getHintList(pluginVars, true);
  var hintSuffix = pluginVars.hintSuffix;
  var varHintUrl = varHintList ? undefined : getCgiUrl(pluginVars.hintUrl);
  if (Array.isArray(hintSuffix)) {
    hintSuffix = hintSuffix.filter(function(suffix) {
      return HINT_SUFFIX_RE.test(suffix);
    });
    var len = hintSuffix.length;
    if (!len) {
      hintSuffix = undefined;
    } else if (len > 10) {
      hintSuffix = hintSuffix.slice(0, 10);
    }
  } else {
    hintSuffix = undefined;
  }
  if (varHintList || varHintUrl || hintSuffix) {
    return {
      hintSuffix: hintSuffix,
      hintUrl: varHintUrl,
      hintList: varHintList
    };
  }
  return true;
};

function toRelPath(str) {
  return str.replace(/^\/+/, '');
}

exports.getStaticDir = function (conf) {
  var staticDir = conf.staticDir;
  if (
    !staticDir ||
    typeof staticDir !== 'string' ||
    !PATH_RE.test(staticDir) ||
    staticDir.length > 100
  ) {
    return;
  }
  return toRelPath(staticDir.replace(/^\/+/, ''));
};

var index = 0;

exports.getReqId = function (now) {
  if (index > 999) {
    index = 0;
  }
  return (now || Date.now()) + '-' + common.padLeft(index++, 3) + workerIndex;
};

exports.onSocketEnd = common.onSocketEnd;

var onReadEnd = common.onReadEnd;
exports.onReadEnd = onReadEnd;
exports.onWriteEnd = common.onWriteEnd;

exports.getEmptyRes = function getRes() {
  var res = common.createTransform();
  res._transform = noop;
  res.on('data', noop);
  res.destroy = noop;
  return res;
};

var REQ_HEADER_RE = /^req\.?H(?:eaders?)?\.(.+)$/i;
var RES_HEADER_RE = /^res\.?H(?:eaders?)?\.(.+)$/i;
var TRAILER_RE = /trailer\.(.+)$/;
var HEADER_RE = /^headers\.(.+)$/;
var REQ_COOKIE_RE = /^req\.?C(?:ookies?)?\.([\s\S]+)$/i;
var RES_COOKIE_RE = /^res\.?C(?:ookies?)?\.([\s\S]+)$/i;
var REQ_BODY_RE = /^req\.?B(?:ody?)?\.([\s\S]+)$/i;
var RES_BODY_RE = /^res\.?B(?:ody?)?\.([\s\S]+)$/i;
var COOKIE_RE = /^cookies?\.([\s\S]+)$/i;
var QUERY_RE = /^(?:query|params|url\.?Params?)\.([\s\S]+)$/i;
var QUERY_STRING_RE = /^(?:query|params|url\.?Params?)$/i;
var PATH_INDEX_RE = /^pathname(?:\.?(-?\d+|first|last))?$/i;

exports.parseDelQuery = function(req, delType) {
  var query;
  var paths;
  var deleteRule = req['delete'];
  if (deleteRule) {
    Object.keys(deleteRule).forEach(function (prop) {
      if (QUERY_RE.test(prop)) {
        query = query || {};
        query[RegExp.$1] = 1;
      } else if (QUERY_STRING_RE.test(prop)) {
        req._delQueryString = true;
      } else if (PATH_INDEX_RE.test(prop)) {
        paths = paths || {};
        prop = RegExp.$1;
        paths[prop === 'first' ? '0' : prop || 'all'] = 1;
      } else if (delType) {
        if (prop === 'reqType' || prop === 'req.type') {
          delType.reqType = true;
        } else if (prop === 'reqCharset' || prop === 'req.charset') {
          delType.reqCharset = true;
        }
      }
    });
  }
  return { query: query, paths: paths };
};

exports.deleteQuery = function(url, props, clear) {
  if (!props && !clear) {
    return url;
  }
  var index = url.indexOf('?');
  if (index === -1) {
    return url;
  }
  if (clear) {
    return url.substring(0, index);
  }
  var query = url.substring(index + 1);
  if (!query) {
    return url;
  }
  query = query.split('&').filter(function(item) {
    var i = item.indexOf('=');
    return !props[i === -1 ? item : item.substring(0, i)];
  }).join('&');
  return url.substring(0, query ? index + 1 : index) + query;
};

function parseDeleteRule(req, p1, p2) {
  var result;
  var deleteRule = req['delete'];
  if (deleteRule) {
    Object.keys(deleteRule).forEach(function (prop) {
      if ((p1 && p1.test(prop)) || (p2 && p2.test(prop))) {
        result = result || {};
        result[RegExp.$1] = 1;
      }
    });
  }
  return result;
}

function parseDelReqCookies(req) {
  return parseDeleteRule(req, REQ_COOKIE_RE, COOKIE_RE);
}

exports.parseDelReqBody = function(req) {
  return parseDeleteRule(req, REQ_BODY_RE);
};

exports.parseDelResBody = function(req) {
  return parseDeleteRule(req, RES_BODY_RE);
};

exports.deleteProps = function(obj, keys) {
  keys = obj && keys && Object.keys(keys);
  if (keys && keys.length) {
    keys.forEach(function(key) {
      common.deleteProps(obj, key);
    });
  }
};

function getDomain(req) {
  var host = req._w2hostname;
  if (typeof host !== 'string') {
    return;
  }
  host = host.split('.');
  var len = host.length;
  if (len < 3) {
    return;
  }
  if (len === 3) {
    host[0] = '';
  } else {
    host.shift();
  }
  return host.join('.');
}

function parseDelResCookies(req) {
  var resCookies;
  var deleteRule = req['delete'];
  if (deleteRule) {
    Object.keys(deleteRule).forEach(function (prop) {
      if (RES_COOKIE_RE.test(prop) || COOKIE_RE.test(prop)) {
        resCookies = resCookies || {};
        var list = [EXP_COOKIE, EXP_SECURE_COOKIE];
        resCookies[RegExp.$1] = list;
        var domain = getDomain(req);
        if (domain) {
          EXP_COOKIE_D.domain = domain;
          EXP_SECURE_COOKIE_D.domain = domain;
          list.push(EXP_COOKIE_D, EXP_SECURE_COOKIE_D);
        }
      }
    });
  }
  return resCookies;
}

exports.parseDelProps = function(req) {
  var deleteRule = req['delete'];
  var resHeaders;
  var trailers;
  var resType;
  var resCharset;

  if (deleteRule) {
    Object.keys(deleteRule).forEach(function (prop) {
      if (RES_HEADER_RE.test(prop)) {
        resHeaders = resHeaders || {};
        resHeaders[RegExp.$1.toLowerCase()] = 1;
      } else if (HEADER_RE.test(prop)) {
        resHeaders = resHeaders || {};
        resHeaders[RegExp.$1.toLowerCase()] = 1;
      } else if (TRAILER_RE.test(prop)) {
        trailers = trailers || {};
        trailers[RegExp.$1.toLowerCase()] = 1;
      } else if (prop === 'resType' || prop === 'res.type') {
        resType = true;
      } else if (prop === 'resCharset' || prop === 'res.charset') {
        resCharset = true;
      }
    });
  }
  return {
    resHeaders: resHeaders,
    trailers: trailers,
    resType: resType,
    resCharset: resCharset
  };
};

function parseDelResHeaders(req) {
  var deleteRule = req['delete'];
  var result;

  if (deleteRule) {
    Object.keys(deleteRule).forEach(function (prop) {
      if (RES_HEADER_RE.test(prop)) {
        result = result || {};
        result[RegExp.$1.toLowerCase()] = 1;
      } else if (HEADER_RE.test(prop)) {
        result = result || {};
        result[RegExp.$1.toLowerCase()] = 1;
      }
    });
  }
  return result;
}

exports.deleteResHeaders = function(req, headers) {
  var props = parseDelResHeaders(req);
  if (props) {
    Object.keys(props).forEach(function (name) {
      delete headers[name];
    });
  }
};

function parseDelReqHeaders(req) {
  var result;
  var deleteRule = req['delete'];
  if (deleteRule) {
    Object.keys(deleteRule).forEach(function (prop) {
      if (REQ_HEADER_RE.test(prop)) {
        result = result || {};
        result[RegExp.$1.toLowerCase()] = 1;
      } else if (HEADER_RE.test(prop)) {
        result = result || {};
        result[RegExp.$1.toLowerCase()] = 1;
      }
    });
  }
  return result;
}

exports.deleteReqHeaders = function (req) {
  var props = parseDelReqHeaders(req);
  if (props) {
    var headers = req.headers;
    Object.keys(props).forEach(function (name) {
      delete headers[name];
    });
  }
};


function parseOrigin(origin) {
  if (!isString(origin)) {
    return;
  }
  var index = origin.indexOf('//');
  if (index !== -1) {
    index = origin.indexOf('/', index + 2);
    if (index != -1) {
      origin = origin.substring(0, index);
    }
  }
  return origin;
}

exports.setReqCors = function (data, cors) {
  if (!cors) {
    return;
  }
  cors = lowerCaseify(cors);
  var origin;
  if (cors.origin === '*') {
    origin = cors.origin;
  } else if (isUrl(cors.origin)) {
    origin = parseOrigin(cors.origin);
  }
  if (origin !== undefined) {
    setHeader(data, 'origin', origin);
  } else if (cors['*'] === '') {
    setHeader(data, 'origin', '*');
  }
  if (cors.method !== undefined) {
    setHeader(data, 'access-control-request-method', cors.method);
  }
  if (cors.headers !== undefined) {
    setHeader(data, 'access-control-request-headers', cors.headers);
  }
};

exports.setResCors = function (data, cors, req) {
  if (!cors) {
    return;
  }
  cors = lowerCaseify(cors);
  var cusOrigin;
  if (cors.origin === '*') {
    cusOrigin = cors.origin;
  } else if (isUrl(cors.origin)) {
    cusOrigin = parseOrigin(cors.origin);
  }
  var isEnable = cors.enable;
  var isOptions = req.method === 'OPTIONS';
  var isStar = cors['*'] === '';
  if (cusOrigin || isEnable) {
    var origin = cusOrigin || req.headers.origin;
    if (origin) {
      setHeaders(data, {
        'access-control-allow-credentials': true,
        'access-control-allow-origin': origin
      });
    }
  } else if (isStar) {
    setHeader(data, 'access-control-allow-origin', '*');
  }

  if (cors.methods !== undefined) {
    setHeader(data, 'access-control-allow-methods', cors.methods);
  }
  var autoComp = isOptions && (isStar || isEnable);
  if (cors.headers !== undefined) {
    var operate = isOptions ? 'allow' : 'expose';
    setHeader(data, 'access-control-' + operate + '-headers', cors.headers);
  } else if (autoComp) {
    var headers = req.headers['access-control-request-headers'];
    if (headers) {
      setHeader(data, 'access-control-allow-headers', headers);
    }
  }

  if (cors.credentials !== undefined) {
    setHeader(data, 'access-control-allow-credentials', cors.credentials);
  } else if (autoComp) {
    var method = req.headers['access-control-request-method'];
    if (method) {
      setHeader(data, 'access-control-allow-methods', method);
    }
  }

  if (cors.maxage !== undefined) {
    setHeader(data, 'access-control-max-age', cors.maxage);
  }
};

exports.disableReqProps = function (req) {
  var disable = req.disable;
  var headers = req.headers;

  if (disable.ua) {
    delete headers['user-agent'];
  }

  if (disable.gzip || disable.encoding || disable.zip || isEnable(req, 'captureStream')) {
    delete headers['accept-encoding'];
  }

  if (
    disable.cookie ||
    disable.cookies ||
    disable.reqCookie ||
    disable.reqCookies
  ) {
    delete headers.cookie;
  }

  if (disable.referer || disable.referrer) {
    delete headers.referer;
  }

  if (disable.ajax) {
    delete headers['x-requested-with'];
  }

  if (disable.cache) {
    disableReqCache(headers);
  }
};

exports.disableResProps = function (req, headers) {
  var disable = req.disable;
  if (
    disable.cookie ||
    disable.cookies ||
    disable.resCookie ||
    disable.resCookies
  ) {
    delete headers['set-cookie'];
  }
  if (disable.cache) {
    headers['cache-control'] = 'no-cache';
    headers.expires = new Date(Date.now() - 60000000).toGMTString();
    headers.pragma = 'no-cache';
  }
  disable.csp && disableCSP(headers);
};

var G_INVALID_NAME_CHAR_RE = /[^\x00-\xFF]|[\r\n;=%]/gu;
var INVALID_NAME_CHAR_RE = /[\r\n;=]/;
function escapeName(name) {
  if (
    !name ||
    (!NON_LATIN1_RE.test(name) && !INVALID_NAME_CHAR_RE.test(name))
  ) {
    return name;
  }
  return name.replace(G_INVALID_NAME_CHAR_RE, safeEncodeURIComponent);
}

var G_INVALID_VALUE_CHAR_RE = /[^\x00-\xFF]|[\r\n;%]/gu;
var INVALID_VALUE_CHAR_RE = /[\r\n;]/;
function escapeValue(value) {
  if (!isString(value)) {
    return (value = value == null ? '' : String(value));
  }
  if (!NON_LATIN1_RE.test(value) && !INVALID_VALUE_CHAR_RE.test(value)) {
    return value;
  }
  return value.replace(G_INVALID_VALUE_CHAR_RE, safeEncodeURIComponent);
}

exports.setReqCookies = function (data, cookies, curCookies, req) {
  var list = cookies && Object.keys(cookies);
  var notEmpty = list && list.length;
  var delKeys = parseDelReqCookies(req);
  if (!notEmpty && (!delKeys || !curCookies)) {
    return;
  }
  var result = {};
  if (isString(curCookies)) {
    curCookies.split(/;\s*/g).forEach(function (cookie) {
      var index = cookie.indexOf('=');
      var key = cookie;
      var value = null;
      if (index !== -1) {
        key = cookie.substring(0, index);
        value = cookie.substring(index + 1);
      }
      if (!delKeys || !delKeys[key]) {
        result[key] = value;
      }
    });
  }

  notEmpty && list.forEach(function (name) {
    var escName = escapeName(name);
    if (!delKeys || (!delKeys[name] && !delKeys[escName])) {
      var value = cookies[name];
      value = value && typeof value == 'object' ? value.value : value;
      result[escName] = value ? escapeValue(value) : value;
    }
  });

  cookies = Object.keys(result)
    .map(function (name) {
      var value = result[name];
      return name + '=' + (value == null ? '' : value);
    })
    .join('; ');
  setHeader(data, 'cookie', cookies);
};

// First attribute that is set, so 0 counts too (maxAge: 0 deletes the cookie)
function getCookieAttr(cookie, names) {
  for (var i = 0, len = names.length; i < len; i++) {
    var value = cookie[names[i]];
    if (value != null) {
      return value;
    }
  }
}

function getCookieItem(name, cookie) {
  if (!cookie || typeof cookie != 'object') {
    return name + '=' + (cookie == null ? '' : cookie);
  }
  var attrs = [name + '=' + escapeValue(getCookieAttr(cookie, ['value', 'Value']))];
  var maxAge = getCookieAttr(cookie, ['maxAge', 'maxage', 'MaxAge', 'Max-Age', 'max-age']);
  maxAge = parseInt(maxAge, 10);
  if (!Number.isNaN(maxAge)) {
    attrs.push('Expires=' + new Date(Date.now() + maxAge * 1000).toGMTString());
    attrs.push('Max-Age=' + (maxAge === EXPIRED_SEC ? 0 : maxAge));
  }

  (cookie.secure || cookie.Secure) && attrs.push('Secure');
  (cookie.httpOnly || cookie.HttpOnly || cookie.httponly) && attrs.push('HttpOnly');
  (cookie.partitioned || cookie.Partitioned) && attrs.push('Partitioned');
  var path = cookie.path || cookie.Path;
  var domain = cookie.domain || cookie.Domain;
  var sameSite = cookie.sameSite || cookie.samesite || cookie.SameSite;
  path && attrs.push('Path=' + path);
  domain && attrs.push('Domain=' + domain);
  sameSite && attrs.push('SameSite=' + sameSite);
  return attrs.join('; ');
}

function addMapArr(obj, key, value) {
  var arr = obj[key] || [];
  arr.push(value);
  obj[key] = arr;
}

exports.setResCookies = function (data, cookies, req) {
  var delKeys = parseDelResCookies(req);
  if (delKeys) {
    cookies = cookies ? extend(cookies, delKeys) : delKeys;
  }
  var list = cookies && Object.keys(cookies);
  var notEmpty = list && list.length;
  if (!notEmpty) {
    return;
  }
  var curCookies = data.headers && data.headers['set-cookie'];
  if (!Array.isArray(curCookies)) {
    curCookies = curCookies ? [curCookies + ''] : [];
  }

  var curData = {};
  curCookies.forEach(function (cookie) {
    var index = cookie.indexOf('=');
    var key = cookie;
    if (index !== -1) {
      key = cookie.substring(0, index);
    }
    addMapArr(curData, key, cookie);
  });
  var result = {};
  list.forEach(function (name) {
    var cookie = cookies[name];
    name = escapeName(name);
    if (Array.isArray(cookie)) {
      cookie.forEach(function(value) {
        addMapArr(result, name, getCookieItem(name, value));
      });
    } else {
      addMapArr(result, name, getCookieItem(name, cookie));
    }
  });
  extend(curData, result);
  result = [];
  Object.keys(curData).forEach(function (name) {
    curData[name].forEach(function(value) {
      result.push(value);
    });
  });
  setHeader(data, 'set-cookie', result);
};

exports.escapeRegExp = common.escapeRegExp;

exports.checkTlsError = function (err) {
  if (!err) {
    return false;
  }
  if (err.code === 'EPROTO') {
    return true;
  }
  var stack = err.stack || err.message;
  if (!isString(stack)) {
    return false;
  }
  if (
    stack.indexOf('TLSSocket.onHangUp') !== -1 ||
    stack.indexOf('statusCode=502') !== -1
  ) {
    return true;
  }
  return stack.toLowerCase().indexOf('openssl') !== -1;
};
exports.checkAuto2Http = function (req, ip, proxyUrl) {
  return (
    !req.disable.auto2http &&
    (req.enable.auto2http ||
      req.rules.host ||
      (proxyUrl ? req._phost : isLocalAddress(ip)))
  );
};

exports.setProxyHost = function (req, options, reserve) {
  var phost = req._phost || options;
  var opts = reserve ? options : extend({}, options);
  opts.host = phost.hostname;
  if (phost.port > 0) {
    opts.port = phost.port;
  }
  opts.headers = opts.headers || {};
  common.setRawHeader(opts.headers, 'host', joinIpPort(opts.host, opts.port));
  return opts;
};

var RESPONSE_FOR_NAME = /^name=(.+)$/;
exports.setResponseFor = function (rules, headers, req, serverIp, phost) {
  var responseFor = getMatcherValue(rules.responseFor);
  phost = phost && phost.host;
  if (!responseFor) {
    if (req.isPluginReq) {
      var isLocal1 = isLocalAddress(serverIp);
      var isLocal2 = !phost || isLocalAddress(phost);
      if (!isLocal1 || !isLocal2) {
        responseFor = trimStr(headers['x-whistle-response-for']);
        responseFor = responseFor
          ? responseFor.split(',').map(trim).filter(noop)
          : [];
        if (!isLocal2 && responseFor.indexOf(phost) === -1) {
          responseFor.push(phost);
        }
        if (!isLocal1 && responseFor.indexOf(serverIp) === -1) {
          responseFor.push(serverIp);
        }
        headers['x-whistle-response-for'] = responseFor.join(', ');
      }
    }
    return;
  }
  var reqHeaders = req.headers;
  if (RESPONSE_FOR_NAME.test(responseFor)) {
    var result = RegExp.$1.toLowerCase().split(',');
    var reqResult = [];
    result = result
      .map(function (name) {
        if (name.indexOf('req.') === 0) {
          name = reqHeaders[name.substring(4)];
          name && reqResult.push(name);
          return;
        }
        return headers[name];
      })
      .filter(noop);
    if (phost && result.indexOf(phost) === -1) {
      result.push(phost);
    }
    serverIp = serverIp || '127.0.0.1';
    if (result.indexOf(serverIp) === -1) {
      result.push(serverIp);
    }
    responseFor = result.concat(reqResult).join(', ');
  }
  headers['x-whistle-response-for'] = responseFor;
};

var CONFIG_VAR_RE = /\${(port|version)}/gi;
var PLUGIN_RULES_URL_RE = /^whistle\.([a-z\d_-]+)(?:$|\/)/i;
var PLUGIN_KEY_RE =/^\$(?:whistle\.)?([a-z\d_-]+)[/:]([\S\s]+)$/;
var REL_PATH_RE = /^[\w.-]+(?:[\\/]|$)/;

function setConfigVarFn(_, name) {
  return config[name.toLowerCase()];
}

function getRemoteRules(apo, rulesUrl, root) {
  var headers = config.runtimeHeaders;
  var pluginName;
  if (PLUGIN_RULES_URL_RE.test(rulesUrl)) {
    pluginName = RegExp.$1;
    rulesUrl = pluginName + '/' + rulesUrl.substring(RegExp['$&'].length);
    headers = config.pluginHeaders;
  } else if (PLUGIN_KEY_RE.test(rulesUrl)) {
    pluginName = RegExp.$1;
    rulesUrl = pluginName + '/api/key/value?key=' + safeEncodeURIComponent(RegExp.$2);
    headers = config.pluginHeaders;
  }
  if (apo) {
    rulesUrl = rulesUrl.replace(CONFIG_VAR_RE, setConfigVarFn);
  }
  if (root && !pluginName && REL_PATH_RE.test(rulesUrl) && !(rulesUrl = joinPath(root, rulesUrl))) {
    return '';
  }
  return httpMgr.add(rulesUrl, headers, pluginName);
}

exports.getRemoteRules = getRemoteRules;

var MAX_REMOTE_RULES_COUNT = 20;
var REMOTE_RULES_RE = /^\s*@(`?)(whistle\.[a-z\d_\-]+(?:\/[^\s#]*)?|(?:https?:\/\/|[a-z]:[\\/]|~?\/)[^\s#]+|\$(?:whistle\.)?[a-z\d_-]+[/:][^\s#]+)\s*?\1(?:#.*)?$/gim;

exports.getRemoteRulesResolver = function(inlineValues) {
  var index = 0;
  return function(text, file) {
    return text.replace(REMOTE_RULES_RE, function (_, apo, rulesUrl) {
      if (index >= MAX_REMOTE_RULES_COUNT) {
        return '';
      }
      ++index;
      return resolveInlineValues(getRemoteRules(apo, rulesUrl), inlineValues, file);
    });
  };
};

function isCustomParser(req) {
  var enable = req.enable;
  var disable = req.disable;
  return enable && (enable.customParser || enable.customFrames) && (!disable || (!disable.customParser && !disable.customFrames));
}
exports.isCustomParser = isCustomParser;

exports.getParserStatus = function (req) {
  if (!isCustomParser(req)) {
    return;
  }
  var enable = req.enable;
  var customParser = ['custom'];
  if (enable.pauseSend) {
    customParser.push('pauseSend');
  } else if (enable.ignoreSend) {
    customParser.push('ignoreSend');
  }
  if (enable.pauseReceive) {
    customParser.push('pauseReceive');
  } else if (enable.ignoreReceive) {
    customParser.push('ignoreReceive');
  }
  return customParser.join();
};

exports.isInspect = function (enable) {
  return (
    enable.inspect ||
    enable.pauseReceive ||
    enable.pauseSend ||
    enable.ignoreReceive ||
    enable.ignoreSend
  );
};

var BYTES_RANGE_RE = /^\s*bytes=/i;

exports.parseRange = function (req, size) {
  var range = size && req.headers.range;
  if (!range || !BYTES_RANGE_RE.test(range)) {
    return;
  }
  range = range.substring(range.indexOf('=') + 1).trim();
  if (!range) {
    return;
  }
  var start = size;
  var end = -1;
  range.split(',').forEach(function (item) {
    item = item.split('-');
    var s = parseInt(item[0], 10);
    var e = parseInt(item[1], 10);
    if (isNaN(s)) {
      // `-N` means the last N bytes
      if (!e || item[0].trim()) {
        return;
      }
      s = Math.max(size - e, 0);
      e = size - 1;
    } else if (isNaN(e)) {
      e = size - 1;
    }
    start = Math.min(s, start);
    end = Math.max(end, e);
  });
  if (start < 0 || end < 0 || start > end || end >= size) {
    return;
  }
  return {
    start: start,
    end: end
  };
};

exports.parseClientInfo = function (req) {
  var headers = req.headers;
  var testId = headers[config.TEST_HEADER];
  if (testId) {
    delete headers[config.TEST_HEADER];
    req._testId = testId;
  }
  if (headers[config.FROM_COM_HEADER] === '1') {
    req.fromComposer = true;
    req._disabledProxyRules = !!headers[config.DISABLE_RULES_HEADER];
    delete headers[config.FROM_COM_HEADER];
    delete headers[config.DISABLE_RULES_HEADER];
  }
  var socket = req.socket || '';
  if (socket.fromTunnel) {
    req.fromTunnel = true;
  }
  var clientInfo = headers[clientInfoKey];
  if (clientInfo) {
    delete headers[clientInfoKey];
    clientInfo = String(clientInfo).split(',');
    if (!net.isIP(clientInfo[0]) || !(clientInfo[1] > 0)) {
      return '';
    }
    req.fromTunnel = true;
    socket.fromTunnel = true;
  }
  return clientInfo || '';
};

exports.checkPluginReqOnce = function (req, raw) {
  var isPluginReq = req.headers[config.PROXY_ID_HEADER];
  if (raw ? isPluginReq : isPluginReq == 1) {
    delete req.headers[config.PROXY_ID_HEADER];
  }
  req._isPureInternalReq = isPluginReq == 'internal';
  if (req._isPureInternalReq || isPluginReq == 'internalx') {
    req._isInternalReq = true;
    delete req.headers[config.PROXY_ID_HEADER];
  }
  return isPluginReq;
};

exports.showPluginReq = function(req) {
  return !req.isPluginReq || config.showPluginReq;
};

exports.checkPort = function (port, host, cb) {
  if (typeof host !== 'string') {
    cb = host;
    host = '127.0.0.1';
  }
  if (!port) {
    return cb();
  }
  var server = http.createServer();
  server.listen(port, host, function () {
    server.close(cb);
  });
};

var boundIpDeferMap = {};
exports.getBoundIp = function (host, cb) {
  if (typeof host === 'function') {
    cb = host;
    host = null;
  }
  host = host || config.defaultHost;
  if (!host || net.isIP(host)) {
    return cb(host);
  }
  var boundIpDefer = boundIpDeferMap[host];
  if (boundIpDefer) {
    return boundIpDefer.then(cb);
  }
  boundIpDeferMap[host] = boundIpDefer = new Promise(function(resolve) {
    dns.lookup(host, function (err, ip) {
      if (err) {
        throw err;
      }
      resolve(ip);
    });
  });
  boundIpDefer.then(cb);
};

function getPluginConfig(conf, name) {
  var result;
  if (conf != null) {
    try {
      result = JSON.stringify(conf);
    } catch (e) {}
  }
  return (
    '<script>window.' +
    (name || 'whistleMenuConfig') +
    ' = ' +
    (result || '{}') +
    ';</script>'
  );
}

exports.getPluginMenuConfig = function (conf) {
  return getPluginConfig(conf.menuConfig);
};

exports.getPluginInspectorConfig = function (conf) {
  return getPluginConfig(conf.inspectorConfig, 'whistleInspectorConfig');
};

function isIllegalcHeader(name, value) {
  switch (name) {
  case h2Consts.HTTP2_HEADER_CONNECTION:
  case h2Consts.HTTP2_HEADER_UPGRADE:
  case h2Consts.HTTP2_HEADER_HOST:
  case h2Consts.HTTP2_HEADER_HTTP2_SETTINGS:
  case h2Consts.HTTP2_HEADER_KEEP_ALIVE:
  case h2Consts.HTTP2_HEADER_PROXY_CONNECTION:
  case h2Consts.HTTP2_HEADER_TRANSFER_ENCODING:
    return true;
  case h2Consts.HTTP2_HEADER_TE:
    return value !== 'trailers';
  default:
    return false;
  }
}

exports.formatH2Headers = function (req) {
  var headers = req.headers;
  var connectionOptions = getConnectionOptions(headers.connection);
  var newHeaders = {};
  Object.keys(headers).forEach(function (name) {
    var value = headers[name];
    if (connectionOptions.indexOf(name) === -1 && !isIllegalcHeader(name, value)) {
      newHeaders[name] = value;
    }
  });
  preserveReqHeaderLines(
    newHeaders, req._rawReqHeaderLines || req.rawHeaders, null, req._reqHeaderOverrides, true
  );
  return newHeaders;
};

function getProp(obj, key, def) {
  key = key.split('.');
  for (var i = 0; i < key.length; i++) {
    obj = obj ? obj[key[i]] : undefined;
  }
  return obj == null ? def : obj;
}

var PLUGIN_VAR_RE =
  /\{\{(?:whistlePluginName|whistlePluginPackage\.([^}\s]+))\}\}/g;

exports.renderPluginRules = function (rules, pkg, simpleName) {
  return (
    rules &&
    rules.replace(PLUGIN_VAR_RE, function (_, key) {
      return key ? getProp(pkg, key, '') : simpleName;
    })
  );
};

exports.setClientCert = function (options, key, cert, isPfx, cacheKey) {
  if (!cert) {
    return;
  }
  options.cacheKey = cacheKey;
  if (isPfx) {
    options.pfx = cert;
    if (key) {
      options.passphrase = key;
    }
  } else {
    options.key = key;
    options.cert = cert;
  }
};

function isDisableUserLogin(rule, req) {
  if (rule.lineProps.enableUserLogin || (req && req.enable && req.enable.userLogin)) {
    return false;
  }
  return rule.lineProps.disableUserLogin || (req && req.disable && req.disable.userLogin);
}

exports.isDisableUserLogin = isDisableUserLogin;

exports.getStatusCodeFromRule = function (rules, req) {
  var rule = rules.rule;
  var isSpec = rule && rule.isSpec;
  if (!isSpec) {
    return;
  }
  var disableUserLogin = isDisableUserLogin(rule, req);
  rule = getMatcherValue(rule) || '';
  var isRedirect = isSpec === 2;
  if (req && isRedirect && rule && compareUrl(rule, req.fullUrl)) {
    req.isWebProtocol = true;
    req.options = parseUrl(req.fullUrl);
    return;
  }
  var code = rule || 200;
  var result = { statusCode: code, headers: {} };
  if (isRedirect) {
    result.statusCode = 302;
    result.headers.location = rule;
  } else  if (!disableUserLogin) {
    handleStatusCode(code, result.headers);
  }
  return result;
};

function removeBody(req, data, isRes) {
  var rule = req['delete'];
  if (rule && (rule.body || rule[isRes ? 'res.body' : 'req.body'])) {
    delete data.top;
    delete data.bottom;
    data.body = EMPTY_BUFFER;
  }
}

exports.removeReqBody = function (req, data) {
  removeBody(req, data);
};

exports.removeResBody = function (req, data) {
  removeBody(req, data, true);
};

function readOneChunk(stream, callback, timeout) {
  if (!stream) {
    return callback();
  }
  var timer;
  var handler = function (chunk) {
    clearTimeout(timer);
    stream.pause();
    stream.removeListener('data', handler);
    stream.removeListener('end', handler);
    callback(chunk);
  };
  if (timeout > 0) {
    timer = setTimeout(handler, timeout);
  }
  stream.on('data', handler);
  onReadEnd(stream, handler);
}

exports.readOneChunk = readOneChunk;

var AUTH_RE = /^(?:username|password)=/;

function formatAuth(obj) {
  if (!obj) {
    return;
  }
  var username = obj.username;
  var password = obj.password;
  return {
    username: username == null ? null : String(username),
    password: password == null ? null : String(password),
    proxy: !!obj.proxy
  };
}

exports.getAuthByRules = function (rules) {
  if (!rules.auth) {
    return;
  }
  var auth = getMatcherValue(rules.auth);
  if (auth[0] === '{' && auth[auth.length - 1] === '}') {
    return formatAuth(parseRawJson(auth)) || {};
  }
  var obj = AUTH_RE.test(auth) && formatAuth(parseQuery(auth, null, null, true));
  if (obj || SLASH_RE.test(auth)) {
    return obj;
  }
  var index = auth.indexOf(':');
  return {
    username: index == -1 ? auth : auth.substring(0, index),
    password: index == -1 ? null : auth.substring(index + 1)
  };
};

exports.lookupType = function (type) {
  return type === 'sse' ? 'text/event-stream' : mime.lookup(type, 'application/octet-stream');
};

exports.getAuthBasic = function (auth) {
  if (!auth) {
    return;
  }
  var basic;
  if (auth.username == null) {
    if (auth.password == null) {
      return;
    }
    basic = [''];
  } else {
    basic = [auth.username];
  }
  if (auth.password != null) {
    basic[1] = auth.password;
  }
  return basic && 'Basic ' + toBuffer(basic.join(':')).toString('base64');
};

exports.delay = function (time, callback) {
  if (time > 0) {
    return setTimeout(callback, time);
  }
  callback();
};

var F_HOST_RE = /\bhost\b/i;
var F_PROTO_RE = /\bproto\b/i;
var F_IP_RE = /\b(?:clientIp|ip|for)\b/i;

exports.handleForwardedProps = function (req) {
  var headers = req.headers;
  var props = headers[FWD_PROPS_HEADER];
  var enableFwdHost = config.enableFwdHost;
  var enableFwdProto = config.enableFwdProto;
  var enableFwdFor = config.keepXFF;
  if (props != null) {
    enableFwdHost = enableFwdHost || F_HOST_RE.test(props);
    enableFwdProto = enableFwdProto || F_PROTO_RE.test(props);
    enableFwdFor = enableFwdFor || F_IP_RE.test(props);
    if (config.master && enableFwdFor) {
      headers[FWD_PROPS_HEADER] = 'ip';
    } else {
      delete headers[FWD_PROPS_HEADER];
    }
  }
  req.enableXFF = enableFwdFor;
  if (enableFwdHost) {
    var host = headers[FWD_HOST_HEADER];
    if (host) {
      delete headers[FWD_HOST_HEADER];
      headers[REAL_HOST_HEADER] =
        headers[REAL_HOST_HEADER] || host;
    }
  }
  if (enableFwdProto) {
    var proto = headers[HTTPS_PROTO_HEADER];
    if (proto) {
      delete headers[HTTPS_PROTO_HEADER];
      req.isHttps = proto === 'https';
    }
  }
};

exports.filterWeakRule = function (req) {
  var rule = req.rules && req.rules.rule;
  if (!rule) {
    return;
  }
  var proxy = req.rules.proxy;
  if ((!proxy || proxy.lineProps.proxyHostOnly) && !req.rules.host) {
    return;
  }
  if (rule.lineProps.weakRule || isEnable(req, 'weakRule')) {
    delete req.rules.rule;
  }
};

exports.setPluginMgr = function(p) {
  pluginMgr = p;
};


function setTunnelHeaders(headers, remoteData) {
  var tunnelFirst = remoteData.tunnelFirst;
  if (remoteData.clientId) {
    headers[config.CLIENT_ID_HEADER] = remoteData.clientId;
  }
  if (
      remoteData.proxyAuth &&
      (tunnelFirst || !headers['proxy-authorization'])
    ) {
    headers['proxy-authorization'] = remoteData.proxyAuth;
  }
  if (remoteData.tunnelData) {
    headers[TUNNEL_DATA_HEADER] = remoteData.tunnelData;
  }
  if (remoteData.sniPlugin) {
    headers[SNI_PLUGIN_HEADER] = remoteData.sniPlugin;
  }
  var tunnelHeaders = remoteData.headers;
  if (tunnelHeaders) {
    Object.keys(tunnelHeaders).forEach(function (key) {
      if (tunnelFirst || !headers[key]) {
        headers[key] = tunnelHeaders[key];
      }
    });
  }
}

exports.setTunnelHeaders = setTunnelHeaders;

exports.addTunnelData = function(socket, headers) {
  var data = socket[TUNNEL_DATA_HEADER];
  if (!data) {
    data = headers[TEMP_TUNNEL_DATA_HEADER];
    if (data) {
      delete headers[TEMP_TUNNEL_DATA_HEADER];
      try {
        data = decodeURIComponent(data);
        data = JSON.parse(data);
        socket[TUNNEL_DATA_HEADER] = data;
      } catch(e) {
        return;
      }
    }
  }
  data && setTunnelHeaders(headers, data);
};

function _isInternalProxy(rule) {
  return rule && rule.lineProps.internalProxy;
}

exports.isInternalProxy = function(req) {
  if (isEnable(req, 'internalProxy')) {
    return true;
  }
  var rules = req.rules || '';
  return _isInternalProxy(rules.proxy) || _isInternalProxy(rules.host);
};

var IP_RE = /^(\d{1,3}(?:\.\d{1,3}){3}|localhost|\[[^\]]+\])(?::\d+)$/;
function checkProxyHost(host, filter) {
  var result;
  if (filter.hostPattern) {
    result = filter.hostPattern.test(host);
  } else if (filter.host === '<local>') {
    if (IP_RE.test(host)) {
      host = RegExp.$1;
    }
    result = host === 'localhost' || isLocalAddress(host);
  } else if (filter.host) {
    if (filter.host.slice(-1) === ':') {
      result = !host.indexOf(filter.host);
    } else {
      result = host === filter.host;
    }
  }
  return filter.not ? !result : result;
}

exports.checkProxyHost = function(proxy, host) {
  var filters = proxy && proxy.hostFilter;
  if (filters) {
    if (!host) {
      return false;
    }
    var hasIncludeFilter;
    var include, exclude;
    for (var i = 0, len = filters.length; i < len; i++) {
      var filter = filters[i];
      hasIncludeFilter = hasIncludeFilter || filter.isInclude;
      if ((filter.isInclude ? !include : !exclude) && checkProxyHost(host, filter)) {
        if (filter.isInclude) {
          include = true;
        } else {
          exclude = true;
        }
      }
    }
    return hasIncludeFilter ? include && !exclude : !exclude;
  }
  return true;
};

exports.getInspectorTabs = function(conf) {
  return conf.inspectorsTabs || conf.inspectorsTab || conf.inspectorTabs || conf.inspectorTab || '';
};


var SPEC_PATH = '/_WHISTLE_5b6af7b9884e1165_/';

exports.removeSpecPath = function(req) {
  var specPath = config.SPEC_PATH || SPEC_PATH;
  if (req.url && req.url.indexOf(specPath) !== -1) {
    req.url = req.url.replace(specPath, '/');
  }
};

function getRulesText(req) {
  var rules = req.rules;
  var keys = rules && Object.keys(rules);
  if (!keys || !keys.length) {
    return;
  }
  return safeEncodeURIComponent(keys.map(function(key) {
    var rule = rules[key];
    return rule.rawPattern + ' ' + rule.rawMatcher;
  }).join('\n'));
}

exports.addMatchedRules = function(req, res) {
  var enable = req.enable || '';
  if (!enable || (res ? !isEnable(req, 'responseWithMatchedRules') : !isEnable(req, 'requestWithMatchedRules'))) {
    return;
  }
  var rules = getRulesText(req);
  if (rules) {
    var headers = res ? res.headers : req.headers;
    headers['x-whistle-matched-rules'] = rules;
  }
};

exports.needAbortReq = function(req) {
  var disable = req.disable;
  if (disable.abort || disable.abortReq) {
    return false;
  }
  if (req.enable.abort || req._filters.abort ||
    req.enable.abortReq || req._filters.abortReq) {
    return true;
  }
  return req.isTunnel && disable.tunnel;
};

exports.needAbortRes = function(req) {
  var disable = req.disable;
  if (disable.abort || disable.abortRes) {
    return false;
  }
  if (req.enable.abort || req._filters.abort ||
    req.enable.abortRes || req._filters.abortRes) {
    return true;
  }
  return req.isTunnel && disable.tunnel;
};

var SSE_RE = /^\s*text\/event-stream\s*;?/i;

exports.isSSE = function(res) {
  return SSE_RE.test(res.headers['content-type']);
};

exports.setCharset = function(headers, charset, removeType, removeCharset) {
  if (!charset && !removeType && !removeCharset) {
    return;
  }
  var type = headers['content-type'];
  type = typeof type == 'string' ? type.trim() : '';
  type = type.split(/\s*;\s*/);
  if (removeType) {
    type[0] = '';
  }
  if (removeCharset) {
    type = [type[0]];
  } else if (charset) {
    type[1] = 'charset=' + charset;
  }
  type = type.join('; ');
  if (type) {
    headers['content-type'] = type;
  } else {
    delete headers['content-type'];
  }
};

exports.getNewType = function(type, headers) {
  if (type.indexOf(';') === -1) {
    var curType = headers['content-type'];
    if (typeof curType == 'string' && curType.indexOf(';') !== -1) {
      curType = curType.split(';');
      curType[0] = type;
      type = curType.join(';');
    }
  }
  return type;
};

exports.setRejectUnauthorized = function (req, options) {
  if (req._isInternalReq && req.disable.rejectUnauthorized) {
    options.rejectUnauthorized = false;
  } else {
    options.rejectUnauthorized = config.rejectUnauthorized;
  }
  return options;
};

exports.notStarted = function (err) {
  return err && err.code === 'ECONNREFUSED';
};

exports.getLocalhostIP = function (err, req, domain, curIp) {
  if (!err || req.rules.host || req.disable.lacalhostCompatible ||
    err.code !== 'ECONNREFUSED' || domain !== 'localhost') {
    return;
  }
  if (curIp === '::1') {
    return LOCALHOST;
  }
  if (curIp === LOCALHOST) {
    return '::1';
  }
};

function checkHideProp(e, d, name, filterHide) {
  var hide = 'hide' + name;
  var show = 'show' + name;
  return (e[hide] || d[show] || filterHide) && !e[show] && !d[hide];
}

exports.checkHideProp = checkHideProp;

exports.isHide = function(req) {
  if (!config.captureData) {
    return true;
  }
  var e = req.enable || '';
  var d = req.disable || '';
  return req.fromComposer ? checkHideProp(e, d, 'Composer') : checkHideProp(e, d, '', req._filters && req._filters.hide);
};


var frameIndex = 0;

exports.MAX_FRAME_PAYLOAD = 1024 * 1024;

exports.getFrameId = function() {
  ++frameIndex;
  if (frameIndex > 999) {
    frameIndex = 0;
  }
  if (frameIndex > 99) {
    return Date.now() + '-' + frameIndex;
  }
  if (frameIndex > 9) {
    return Date.now() + '-0' + frameIndex;
  }
  return Date.now() + '-00' + frameIndex;
};

exports.joinBuffer = function(buf, chunk) {
  if (!buf) {
    return chunk;
  }
  if (!Array.isArray(buf)) {
    return [buf, chunk];
  }
  buf.push(chunk);
  return buf;
};

exports.formatBuffer = function(buf, len) {
  return Array.isArray(buf) ? Buffer.concat(buf, len) : buf;
};

exports.endSocket = function (socket) {
  if (!socket.destroyed && !socket.writableEnded) {
    socket.end();
  }
};
