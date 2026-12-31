require('../util/patch');
var express = require('express');
var fork = require('pfork').fork;
var bodyParser = require('body-parser');
var multer = require('multer2');
var fs = require('fs');
var fse = require('fs-extra2');
var path = require('path');
var gzip = require('zlib').gzip;
var util = require('./util');
var extractSaz = require('./extract-saz');
var generateSaz = require('./generate-saz');
var getServer = require('hagent').getServer;
var composer = require('./composer');
var handleComposeData = require('./compose-data');
var Limiter = require('async-limiter');
var common = require('../util/common');
var logger = require('./console-log');

var INSTALL_SCRIPT = path.join(__dirname, 'install.js');
var installChild;
var LOG_RE = /^(\d+)\r(fatal|error|warn|info|debug|log)\r([^\s]*)\r/;
var TEMP_PLUGINS_PATH = path.join(common.getWhistlePath(), '.temp_plugins');
var SESSIONS_FILE_RE = /\.(txt|json|saz)$/i;
var limiter = new Limiter({ concurrency: 10 });
var SAVED_SESSIONS_PATH;
var LIMIT_SIZE = 1024 * 1024 * 128;
var MAX_TEMP_SIZE = 1024 * 1024 * 12;
var MAX_TEMP_PLUGINS_AGE = 1000 * 60 * 10; // 10 minutes
var jsonParser = bodyParser.json({ limit: LIMIT_SIZE });
var config;
var storage = multer.memoryStorage();
var INVALID_NAME_RE = /[\u001e\u001f\u200e\u200f\u200d\u200c\u202a\u202d\u202e\u202c\u206e\u206f\u206b\u206a\u206d\u206c'<>:"\\/|?*]+/g; // eslint-disable-line no-control-regex, no-misleading-character-class
var upload = multer({
  storage: storage,
  fieldSize: LIMIT_SIZE
});
var hasTempPluginsDir;

var ensureTempPluginsDir = function() {
  if (!hasTempPluginsDir) {
    try {
      fse.ensureDirSync(TEMP_PLUGINS_PATH);
      hasTempPluginsDir = true;
    } catch (e) {}
  }
};

ensureTempPluginsDir();

function parseLog(log) {
  if (!log || typeof log !== 'string') {
    return;
  }
  var match = LOG_RE.exec(log);
  return match && {
    t: match[1],
    level: match[2],
    id: match[3],
    text: log.substring(match[0].length)
  };
}

function getFilename(filename, time, count) {
  filename = common.isString(filename) ? filename.replace(INVALID_NAME_RE, '').replace(/\s+/g, ' ').substring(0, 64).trim() : '';
  time = time || Date.now();
  return common.getMonth(time) + '/' + filename + '_' + count + '_' + time;
}

function saveSessions(data, cb) {
  var sessions = data.sessions;
  var count = Array.isArray(sessions) && sessions.length;
  if (!count) {
    return cb();
  }
  limiter.push(function (done) {
    gzip(JSON.stringify(sessions), function(err, buf) {
      done();
      if (err) {
        return cb(err);
      }
      var filename = getFilename(data.filename, 0, count);
      common.writeFile(path.join(SAVED_SESSIONS_PATH, filename), buf, function(e) {
        cb(e, filename.substring(filename.indexOf('/') + 1));
      });
    });
  });
}

function getContent(options) {
  var value = options.value;
  if (value && typeof value === 'string') {
    return value;
  }
  var base64 = options.base64;
  if (base64) {
    try {
      return Buffer.from(base64, 'base64');
    } catch(e) {}
  }
  return '';
}

function getFile(filename, cb) {
  common.getStat(filename, function(err, stat) {
    if (err ? err.code === 'ENOENT' : !stat.isFile()) {
      return cb();
    }
    if (err) {
      return cb(err.message || 'Error');
    }
    if (stat.size > MAX_TEMP_SIZE) {
      return cb('File is too large to load');
    }
    fs.readFile(filename, function(e, data) {
      if (e) {
        return cb(e.message || 'Error');
      }
      cb(null, data);
    });
  });
}

function getTempFiles(list, cb) {
  var len = list.length;
  if (!len) {
    return cb(list);
  }
  if (len > 11) {
    len = 11;
    list = list.slice(0, 11);
  }
  var result = [];
  var execCb = function() {
    --len;
    if (len === 0) {
      cb(result);
    }
  };
  list.forEach(function(filename) {
    filename = common.getTempFilepath(filename);
    if (!filename) {
      return execCb();
    }
    getFile(filename, function(_, data) {
      if (data) {
        result.push(data.toString('base64'));
      }
      execCb();
    });
  });
}

function handleError(clientId, e) {
  if (clientId) {
    e = (typeof e === 'string' ? e : e && e.message) || 'Install failed';
    process.sendData({ type: 'error', error: e.substring(0, 512), clientId: clientId });
  }
}

function cleanTempPlugins() {
  fs.readdir(TEMP_PLUGINS_PATH, function(err, files) {
    setTimeout(cleanTempPlugins, MAX_TEMP_PLUGINS_AGE);
    if (err) {
      return;
    }
    var now = Date.now();
    files.forEach(function(file) {
      if (!common.TGZ_FILE_NAME_RE.test(file)) {
        return;
      }
      fs.stat(path.join(TEMP_PLUGINS_PATH, file), function(err, stats) {
        if (err) {
          return;
        }
        if (Math.abs(now - stats.mtime.getTime()) < MAX_TEMP_PLUGINS_AGE) {
          return;
        }
        fs.unlink(path.join(TEMP_PLUGINS_PATH, file), common.noop);
      });
    });
  });
}

cleanTempPlugins();

function execInstallPlugins(argv, clientId) {
  if (installChild) {
    return installChild.sendData({ type: 'installPlugins', argv: argv, clientId: clientId });
  }
  fork({
    script: INSTALL_SCRIPT,
    debugMode: config.debugMode
  }, function (err, _, child) {
    if (err) {
      return handleError(clientId, err);
    }
    installChild = child;
    child.once('close', function () {
      installChild = null;
    });
    child.on('data', function (data) {
      if (data && data.type === 'error') {
        return handleError(data.clientId, data.data);
      }
    });
    installChild.sendData({ type: 'installPlugins', argv: argv, clientId: clientId });
  });
}

function installPlugins(data, clientId) {
  var argv = data.pkgs.map(function(item) {
    return item.name + (item.version ? '@' + item.version : '');
  });
  if (data.whistleDir) {
    argv.push('--dir=' + data.whistleDir);
  }
  if (data.registry) {
    argv.push('--registry=' + data.registry);
  }
  execInstallPlugins(argv, clientId);
}

function sessionsHandler() {
  var app = express();
  app.use(function (req, res, next) {
    function destroy() {
      res.destroy();
    }
    req.on('error', destroy);
    res.on('error', destroy);
    if (req.headers[common.WHISTLE_UID_HEADER] !== config.uid) {
      return res.status(403).end('Forbidden');
    }
    delete req.headers[common.WHISTLE_UID_HEADER];
    next();
  });
  app.post('/cgi-bin/plugins/install', bodyParser.urlencoded({ extended: true, limit: '1mb'}), function(req, res) {
    var data = common.parsePlugins(req.body);
    if (data) {
      if (config.hasInstaller) {
        process.sendData({ type: 'installPlugins', data: data });
      } else {
        installPlugins(data, req.body.clientId);
      }
    }
    res.json({ ec: 0, count: data ? data.pkgs.length : 0 });
  });
  app.post('/cgi-bin/saved/save', jsonParser, function(req, res) {
    saveSessions(req.body, function(err, filename) {
      res.json({ec: err ? 2 : 0, em: err ? err.message || 'Error' : undefined, filename: filename});
    });
  });
  app.post('/cgi-bin/composer', jsonParser, composer.handleRequest);
  app.get('/cgi-bin/compose-data', handleComposeData);
  app.get('/cgi-bin/saved/list', function(req, res) {
    util.getSavedList(SAVED_SESSIONS_PATH, function(err, list) {
      if (err) {
        return res.json({ ec: 2, em: err.message } );
      }
      common.sendGzip(req, res, { ec: 0, list: list });
    });
  });
  app.post('/cgi-bin/saved/remove', jsonParser, function(req, res) {
    var filename = getFilename(req.body.filename, +req.body.time, +req.body.count);
    fs.unlink(path.join(SAVED_SESSIONS_PATH, filename), function(err) {
      if (err && err.code !== 'ENOENT') {
        return res.json({ ec: 2, em: err.message });
      }
      res.json({ ec: 0 });
    });
  });
  app.get('/cgi-bin/saved/sessions', function(req, res) {
    var filename = getFilename(req.query.filename, +req.query.time, +req.query.count);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip'
    });
    fs.createReadStream(path.join(SAVED_SESSIONS_PATH, filename))
      .on('error', function(err) {
        res.emit('error', err);
      })
      .pipe(res);
  });
  app.get('/cgi-bin/temp/get', function(req, res) {
    var files = req.query.files;
    if (files && typeof files === 'string') {
      return getTempFiles(files.split(','), function(list) {
        common.sendGzip(req, res, { ec: 0, list: list });
      });
    }
    var filename = req.query.filename;
    filename = common.getTempFilepath(filename) || filename;
    getFile(filename, function(em, data) {
      if (em) {
        return res.json({ ec: 2, em: em });
      }
      common.sendGzip(req, res, { ec: 0, value: data && data + '' });
    });
  });
  app.get('/cgi-bin/history', composer.getHistory);
  app.use('/cgi-bin/temp/create',
    jsonParser,
    function(req, res) {
      common.writeTempFile(getContent(req.body), function(e, filename) {
        if (e) {
          return res.json({ ec: 2, em: e.message });
        }
        res.json({ ec: 0, filepath: 'temp/' + filename });
      });
    }
  );
  app.use(
    '/cgi-bin/sessions/import',
    upload.single('importSessions'),
    function (req, res) {
      var file = req.file;
      var suffix;
      if (file && SESSIONS_FILE_RE.test(file.originalname)) {
        suffix = RegExp.$1.toLowerCase();
      }
      if (!suffix || !Buffer.isBuffer(file.buffer)) {
        return res.json([]);
      }
      if (suffix !== 'saz') {
        var sessions = util.parseJSON(file.buffer + '');
        return common.sendGzip(req, res, Array.isArray(sessions) ? sessions : []);
      }
      try {
        extractSaz(file.buffer, function (data) {
          common.sendGzip(req, res, data);
        });
      } catch (e) {
        common.sendRes(res, 500, e.stack);
      }
    }
  );
  app.use('/cgi-bin/log/set', function(req, _, next) {
    req.headers['content-type'] = 'application/json';
    next();
  });
  app.use(bodyParser.urlencoded({ extended: true, limit: LIMIT_SIZE }));
  app.use(jsonParser);
  app.use('/cgi-bin/sessions/export', function (req, res) {
    var body = req.body;
    var type = body.exportFileType;
    var download = function(content) {
      res.attachment(util.getFilename(type, body.exportFilename)).send(content || body.sessions);
    };
    if (type !== 'Fiddler') {
      return download();
    }
    generateSaz(body, function(e, body) {
      if (e) {
        return common.sendRes(res, 500, e.stack);
      }
      download(body);
    });
  });

  app.use('/cgi-bin/log/set', function(req, res) {
    res.setHeader('content-type', 'image/png');
    if (req.method === 'POST') {
      var list = req.body.list;
      if (Array.isArray(list)) {
        var len = Math.min(list.length, 20);
        for (var i = 0; i < len; i++) {
          logger.addLog(parseLog(list[i]));
        }
      }
    } else {
      logger.addLog(req.query);
    }
    res.end();
  });
  app.use('/cgi-bin/log/get', function(req, res) {
    var query = req.query;
    var startLogTime = query.startLogTime;
    var init = startLogTime == -4;
    var stopRecordConsole = startLogTime == -3;
    var curLogId = logger.getLatestId();
    common.sendGzip(req, res, {
      ec: 0,
      log: init || stopRecordConsole ? [] : logger.getLogs(startLogTime, query.count, query.logId),
      curLogId: stopRecordConsole ? undefined : curLogId,
      lastLogId: init ? (curLogId || -2) : (stopRecordConsole ? curLogId : undefined)
    });
  });
  return app;
}

var preList;
(function updateSystyemInfo() {
  var curList = [];
  var isChanged = !preList;
  common.walkInterfaces(function (info) {
    var addr = info.address.toLowerCase();
    curList.push(addr);
    isChanged = isChanged || preList.indexOf(addr) === -1;
  });
  isChanged = isChanged || curList.length !== preList.length;
  preList = curList;
  if (isChanged && process.sendData) {
    process.sendData({ type: 'w2NetworkInterfacesChange' });
  }
  setTimeout(updateSystyemInfo, 2000);
})();

module.exports = function (options, callback) {
  config = options;
  SAVED_SESSIONS_PATH = options.SAVED_SESSIONS_PATH;
  composer.setup(options);
  getServer(function (server, port) {
    server.on('request', sessionsHandler());
    callback(null, { port: port });
  });
};
