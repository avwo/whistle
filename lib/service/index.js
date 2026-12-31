var fork = require('pfork').fork;
var path = require('path');
var LRU = require('lru-cache');
var config = require('../config');

var SCRIPT = path.join(__dirname, 'service.js');
var errors = new LRU({ max: 60, maxAge: 10000 });
var forkOptions;
var curChild;
var curOptions;


var getOptions = function() {
  if (!forkOptions) {
    forkOptions = {};
    /*eslint no-console: "off"*/
    Object.keys(config).forEach(function (name) {
      var value = config[name];
      var type = typeof value;
      if (type == 'string' || type == 'number' || type === 'boolean') {
        forkOptions[name] = value;
      }
    });
    delete forkOptions.value;
    forkOptions.script = SCRIPT;
  }
  return forkOptions;
};

function handleError(data) {
  var error = data.error || 'unknown error';
  var list = errors.get(data.clientId) || [];
  if (list.indexOf(error) !== -1) {
    return;
  }
  list.push(error);
  if (list.length > 12) {
    list.shift();
  }
  errors.set(data.clientId, list);
}

function loadService(callback) {
  if (curChild) {
    return callback(null, curOptions, curChild);
  }
  fork(getOptions(), function (err, options, child) {
    if (err) {
      return callback(err);
    }
    curOptions = options;
    curChild = child;
    child.once('close', function () {
      curChild = null;
    });
    child.on('data', function (data) {
      if (!data) {
        return;
      }
      var type = data.type;
      if (type === 'w2NetworkInterfacesChange') {
        return process.emit('w2NetworkInterfacesChange');
      }
      if (type === 'error') {
        return handleError(data);
      }
      if (type === 'installPlugins' && config.installPlugins) {
        return config.installPlugins(data.data);
      }
    });
    callback(null, options, child);
  }
  );
}

module.exports = loadService;

config.getInstallPluginErrors = function(clientId) {
  var list = errors.get(clientId);
  errors.del(clientId);
  return list;
};
