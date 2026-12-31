var $ = require('jquery');
var util = require('./util');

var auth = util.getQuery().authorization;
var isFunc = util.isFunc;
var isStr = util.isStr;

function param(data) {
  if (data == null || typeof data === 'string') {
    return data || '';
  }
  var list = [];
  Object.keys(data).forEach(function (key) {
    var val = data[key];
    if (val == null) {
      return;
    }
    if (Array.isArray(val)) {
      val.forEach(function (item) {
        list.push(encodeURIComponent(key) + '=' + encodeURIComponent(item == null ? '' : item));
      });
    } else {
      list.push(encodeURIComponent(key) + '=' + encodeURIComponent(val));
    }
  });
  return list.join('&');
}

function ajax(options) {
  var xhr = new XMLHttpRequest();
  var method = (options.type || options.method || 'GET').toUpperCase();
  var data = options.data;
  var isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
  var processData = options.processData !== false;
  var url = options.url;
  if (processData && !isFormData && data != null && typeof data !== 'string') {
    data = param(data);
  }
  if (method === 'GET') {
    if (data) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + data;
    }
    data = null;
  }
  if (options.cache === false && method === 'GET') {
    url += (url.indexOf('?') === -1 ? '?' : '&') + '_=' + Date.now();
  }
  xhr.open(method, url, true);
  if (options.timeout > 0) {
    xhr.timeout = options.timeout;
  }
  if (options.xhrFields && options.xhrFields.withCredentials) {
    xhr.withCredentials = true;
  }
  if (options.headers) {
    Object.keys(options.headers).forEach(function (key) {
      xhr.setRequestHeader(key, options.headers[key]);
    });
  }
  var contentType = options.contentType;
  if (contentType !== false && data != null && (!isFormData || contentType)) {
    xhr.setRequestHeader(
      'Content-Type',
      contentType || 'application/x-www-form-urlencoded; charset=UTF-8'
    );
  }
  var done = false;
  function finish(ok, result, statusText) {
    if (done) {
      return;
    }
    done = true;
    if (ok) {
      options.success && options.success(result, statusText, xhr);
    } else {
      options.error && options.error(xhr, statusText);
    }
  }
  xhr.onload = function () {
    if (xhr.status < 200 || xhr.status >= 300) {
      return finish(false, null, 'error');
    }
    var result = xhr.responseText;
    if (options.dataType === 'json' || options.dataType == null) {
      try {
        result = result ? JSON.parse(result) : null;
      } catch (e) {
        return finish(false, null, 'parsererror');
      }
    }
    finish(true, result, 'success');
  };
  xhr.onerror = function () {
    finish(false, null, 'error');
  };
  xhr.ontimeout = function () {
    finish(false, null, 'timeout');
  };
  xhr.onabort = function () {
    finish(false, null, 'abort');
  };
  xhr.send(data == null ? null : data);
  return xhr;
}

function createCgi(url, settings) {
  var self = this;
  if (isStr(url)) {
    url = { url: url };
  }
  settings = $.extend({ dataType: 'json' }, settings, url);
  url = url.url;
  var queue = [];
  var activeReq;

  function cgiFn(data, callback, options) {
    var opts = { url: isFunc(url) ? url() : url };
    if (isFunc(data)) {
      options = callback;
      callback = data;
      data = null;
    } else {
      opts.data = data;
    }

    options = $.extend(true, {}, settings, options, opts);
    if (activeReq) {
      var mode = options.mode;
      if (mode == 'ignore') {
        return;
      }
      if (mode == 'cancel') {
        activeReq.xhr.abort();
      } else if (mode == 'chain') {
        return queue.push([data, callback, options]);
      }
    }

    var req = {};
    var execCallback = function (data, xhr, em) {
      if (activeReq === req) {
        activeReq = null;
      }
      callback && callback.call(this, data, xhr, em);
      if (!activeReq && queue.length) {
        cgiFn.apply(self, queue.shift());
      }
    };
    options.success = function (data, statusText, xhr) {
      execCallback.call(this, data, xhr);
    };
    options.error = function (xhr, em) {
      if (xhr && em) {
        xhr.errMsg = em;
      }
      execCallback.call(this, false, xhr, em);
    };
    opts = options;
    if (auth && isStr(opts.url)) {
      opts = $.extend({}, opts);
      opts.url += (opts.url.indexOf('?') === -1 ? '?' : '&') + 'authorization=' + auth;
    }
    activeReq = req;
    req.xhr = ajax(opts);
    return req.xhr;
  }

  return cgiFn;
}

function create(obj, settings) {
  var cgi = {};
  util.toKeys(obj).forEach(function (name) {
    cgi[name] = createCgi(obj[name], settings);
  });
  return cgi;
}

module.exports = create;
module.exports.createCgi = createCgi;
