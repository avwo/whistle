var fs = require('fs');
var os = require('os');
var path = require('path');
var use = require('../../bin/use');
var binUtil = require('../../bin/util');
var common = require('../../lib/util/common');

function loadIsolatedApi(getConfigStub, tmpHome) {
  var apiPath = require.resolve('../../bin/api');
  var prevApi = require.cache[apiPath];
  var origGetConfig = use.getConfig;
  var origGetHomedir = common.getHomedir;

  delete require.cache[apiPath];
  use.getConfig = getConfigStub;
  common.getHomedir = function() {
    return tmpHome;
  };
  try {
    return require('../../bin/api');
  } finally {
    use.getConfig = origGetConfig;
    common.getHomedir = origGetHomedir;
    if (prevApi) {
      require.cache[apiPath] = prevApi;
    } else {
      delete require.cache[apiPath];
    }
  }
}

function cleanupTmpHome(tmpHome) {
  try {
    fs.unlinkSync(path.join(tmpHome, '.whistle_api_policy'));
  } catch (e) {}
  try {
    fs.rmdirSync(tmpHome);
  } catch (e) {}
}

module.exports = function() {
  var tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'whistle-api-test-'));
  var cliAvailable = true;
  var clientAvailable = true;
  var cliOptions = binUtil.DEFAULT_OPTIONS;
  var api = loadIsolatedApi(function(isClient, cb) {
    if (isClient === true) {
      if (!clientAvailable) {
        return cb(new Error('No running Whistle client'));
      }
      return cb(null, {
        isClient: true,
        options: { host: '127.0.0.1', port: 8899, specialAuth: 'token' }
      });
    }
    if (!cliAvailable) {
      return cb(new Error('No running Whistle instances'));
    }
    return cb(null, {
      isClient: null,
      options: cliOptions
    });
  }, tmpHome);

  var promise = Promise.resolve()
    .then(function() {
      // Both CLI and client running: primary target determines URL scheme
      api.setPolicy('cliClient');
      return Promise.all([api.createUrl(), api.createUrl('rules')]).then(function(urls) {
        urls[0].should.be.equal('http://127.0.0.1:8899/');
        urls[1].should.be.equal('http://127.0.0.1:8899/#rules');
      });
    })
    .then(function() {
      api.setPolicy('cli');
      return Promise.all([api.createUrl(), api.createUrl('rules')]).then(function(urls) {
        urls[0].should.be.equal('http://127.0.0.1:8899/');
        urls[1].should.be.equal('http://127.0.0.1:8899/#rules');
      });
    })
    .then(function() {
      api.setPolicy('clientCli');
      return Promise.all([api.createUrl(), api.createUrl('rules')]).then(function(urls) {
        urls[0].should.be.equal('whistle://client');
        urls[1].should.be.equal('whistle://client?page=rules');
      });
    })
    .then(function() {
      api.setPolicy('client');
      return Promise.all([api.createUrl(), api.createUrl('rules')]).then(function(urls) {
        urls[0].should.be.equal('whistle://client');
        urls[1].should.be.equal('whistle://client?page=rules');
      });
    })
    .then(function() {
      // Only CLI running: clientCli falls back to CLI -> http URL
      cliAvailable = true;
      clientAvailable = false;
      cliOptions = { host: '127.0.0.1', port: 9900 };
      api.setPolicy('clientCli');
      return Promise.all([api.createUrl(), api.createUrl('network')]).then(function(urls) {
        urls[0].should.be.equal('http://127.0.0.1:9900/');
        urls[1].should.be.equal('http://127.0.0.1:9900/#network');
      });
    })
    .then(function() {
      // Only client running: cliClient falls back to client -> whistle://client URL
      cliAvailable = false;
      clientAvailable = true;
      api.setPolicy('cliClient');
      return Promise.all([api.createUrl(), api.createUrl('rules')]).then(function(urls) {
        urls[0].should.be.equal('whistle://client');
        urls[1].should.be.equal('whistle://client?page=rules');
      });
    })
    .then(function() {
      // DEFAULT_OPTIONS must not be mutated with isClient
      (binUtil.DEFAULT_OPTIONS.isClient === undefined).should.be.true();
      cleanupTmpHome(tmpHome);
    }, function(err) {
      cleanupTmpHome(tmpHome);
      setImmediate(function() {
        throw err;
      });
    });

  return promise;
};
