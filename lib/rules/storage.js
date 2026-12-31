var fs = require('fs');
var fse = require('fs-extra2');
var path = require('path');
var logger = require('../util/logger');
var common = require('../util/common');
var RecycleBin = require('./recycle-bin');

var isGroup = common.isGroup;
var copyFile = common.copyFile;
var readFileSafe = common.readFileTextSync;
var createObj = common.createObj;
var RETRY_INTERVAL = 16000;
var ASCII_RE = /[\x00-\x7f]/g; // eslint-disable-line no-control-regex
var MAX_FILENAME_LEN = 254;
var EMPTY_ARR = [];
var pendingPaths = createObj();

function encodeName(index, name) {
  var filename;
  try {
    filename = index + '.' + encodeURIComponent(name);
    if (filename.length <= MAX_FILENAME_LEN) {
      return filename;
    }
  } catch (e) {}
  try {
    filename = index + '.' + name.replace(ASCII_RE, encodeURIComponent);
    if (filename.length <= MAX_FILENAME_LEN) {
      return filename;
    }
  } catch (e) {
    logger.error(e);
  }
  return index + '.' + name;
}

function readJsonSafe(file) {
  try {
    file = readFileSafe(file);
    file = file && JSON.parse(file);
    return file && createObj(file);
  } catch (e) {}
}

function copyFileObj(file) {
  if (!file) {
    return file;
  }

  return {
    index: file.index,
    name: file.name,
    data: file.data,
    selected: file.selected
  };
}

function withPathLocks(paths, callback) {
  paths = paths.slice().sort().filter(function (name, i, list) {
    return !i || name !== list[i - 1];
  });
  var acquired = [];
  function acquire(index) {
    if (index === paths.length) {
      return callback(function () {
        for (var i = acquired.length - 1; i >= 0; i--) {
          var path = acquired[i];
          var queue = pendingPaths[path];
          queue.shift();
          if (queue.length) {
            queue[0]();
          } else {
            delete pendingPaths[path];
          }
        }
      });
    }
    var path = paths[index];
    var queue = pendingPaths[path] || (pendingPaths[path] = []);
    queue.push(function () {
      acquired.push(path);
      acquire(index + 1);
    });
    if (queue.length === 1) {
      queue[0]();
    }
  }
  acquire(0);
}

function queueFileOperation(file, operation) {
  var queue = file._operations || (file._operations = []);
  queue.push(operation);
  if (queue.length === 1) {
    run();
  }
  function run() {
    queue[0](function () {
      queue.shift();
      if (queue.length) {
        run();
      } else {
        delete file._operations;
      }
    });
  }
}

function compare(v1, v2) {
  return v1 == v2 ? 0 : v1 > v2 ? 1 : -1;
}

function Storage(dir, filters, disabled, allows) {
  var self = this;
  self.recycleBin = new RecycleBin(path.join(dir, '.recycle_bin'));
  var backupDir = path.join(dir, '.backup');
  fse.ensureDirSync(dir);
  fse.ensureDirSync(backupDir);

  self._disabled = disabled === true;
  self._backupDir = backupDir;
  self._files = path.join(dir, 'files');
  self._properties = path.join(dir, 'properties');
  self._backupProps = path.join(backupDir, 'properties');
  fse.ensureDirSync(self._files);
  fse.ensureFileSync(self._properties);

  var maxIndex = -1;
  var files = createObj();
  var fileNames = createObj();
  fileNames.properties = true;

  filters = createObj(filters);
  allows = allows && createObj(allows);
  fs.readdirSync(self._files).forEach(function (file) {
    if (!/^(\d+)\.(.+)$/.test(file)) {
      return;
    }
    var index = parseInt(RegExp.$1, 10);
    var filename = RegExp.$2;
    try {
      filename = decodeURIComponent(filename);
    } catch (e) {
      logger.error(e);
    }
    var filePath = path.join(self._files, file);
    if (files[filename]) {
      return fs.unlinkSync(filePath);
    }
    if (index > maxIndex) {
      maxIndex = index;
    }
    if (filters[filename] || (allows && !allows[filename])) {
      return;
    }
    var data = readFileSafe(filePath);
    var backFile = path.join(backupDir, file);
    if (data) {
      fs.writeFileSync(backFile, data);
    } else {
      data = readFileSafe(backFile) || '';
      if (data) {
        fs.writeFileSync(filePath, data);
      }
    }
    files[filename] = {
      index: index,
      name: filename,
      data: isGroup(filename) ? '' : data
    };
    var newFile = encodeName(index, filename);
    fileNames[newFile] = true;
    if (file !== newFile) {
      fs.writeFileSync(path.join(self._files, newFile), data);
      fs.writeFileSync(path.join(backupDir, newFile), data);
      fs.unlinkSync(filePath);
    }
  });

  var properties = readJsonSafe(self._properties);
  if (properties) {
    fse.outputJsonSync(self._backupProps, properties);
  } else {
    properties = readJsonSafe(self._backupProps);
    if (properties) {
      fse.outputJsonSync(self._properties, properties);
    } else {
      properties = createObj();
    }
  }

  self._cache = {
    maxIndex: maxIndex,
    files: files,
    properties: properties
  };

  var filesOrder = properties.filesOrder;
  if (!Array.isArray(filesOrder)) {
    filesOrder = null;
  }
  filesOrder = Object.keys(files).sort(function (cur, next) {
    if (filesOrder) {
      var curIndex = filesOrder.indexOf(cur);
      if (curIndex !== -1) {
        var nextIndex = filesOrder.indexOf(next);
        if (nextIndex !== -1) {
          return compare(curIndex, nextIndex);
        }
      }
    }
    cur = files[cur];
    next = files[next];
    return compare(cur.index, next.index);
  });
  this._cache.properties['filesOrder'] = filesOrder;
  fs.readdirSync(backupDir).forEach(function (file) {
    if (allows || fileNames[file] || filters[file]) {
      return;
    }
    try {
      fs.unlinkSync(path.join(backupDir, file));
    } catch (e) {}
  });
}

var proto = Storage.prototype;

proto._writeProperties = function () {
  var self = this;
  if (self._disabled || self._writePropertiesPending) {
    self._writePropertiesWaiting = true;
    return;
  }
  clearTimeout(self._writePropertiesTimeout);
  self._writePropertiesWaiting = false;
  self._writePropertiesPending = true;
  withPathLocks([self._properties, self._backupProps], function (release) {
    function finish(err) {
      self._writePropertiesPending = false;
      release();
      if (err) {
        logger.error(err);
        self._writePropertiesTimeout = setTimeout(
          self._writeProperties.bind(self),
          RETRY_INTERVAL
        );
      } else {
        if (self._writePropertiesWaiting) {
          self._writePropertiesWaiting = false;
          self._writeProperties();
        }
      }
    }
    fse.outputJson(self._properties, self._cache.properties, function (err) {
      if (err) {
        return finish(err);
      }
      copyFile(self._properties, self._backupProps, finish);
    });
  });
};

proto._writeFile = function (file) {
  var self = this;
  if (self._disabled || !(file = self._cache.files[file])) {
    return;
  }
  if (file._pending) {
    file._waiting = true;
    return;
  }
  clearTimeout(file._timeout);
  file._waiting = false;
  file._pending = true;
  var filePath = self._getFilePath(file);
  var backupPath = self._getFilePath(file, true);
  queueFileOperation(file, function (next) {
    withPathLocks([filePath, backupPath], function (release) {
      function finish(err) {
        file._pending = false;
        release();
        if (err) {
          logger.error(err);
          if (self._cache.files[file.name] === file) {
            file._timeout = setTimeout(function () {
              if (self._cache.files[file.name] === file) {
                self._writeFile(file.name);
              }
            }, RETRY_INTERVAL);
          }
        } else {
          if (file._waiting) {
            file._waiting = false;
            self._writeFile(file.name);
          }
        }
        next();
      }
      fs.writeFile(filePath, file.data, function (err) {
        if (err) {
          return finish(err);
        }
        copyFile(filePath, backupPath, finish);
      });
    });
  });
};

proto._getFilePath = function (file, backup) {
  file = typeof file == 'string' ? this._cache.files[file] : file;
  var name = encodeName(file.index, file.name);
  return path.join(backup ? this._backupDir : this._files, name);
};

proto.count = function () {
  return this._disabled ? 0 : Object.keys(this._cache.files).length;
};

proto.existsFile = function (file) {
  return !this._disabled && this._cache.files[file];
};

proto.getFileList = function (origObj) {
  var cache = this._cache;
  var files = cache.files;
  var filesOrder = cache.properties.filesOrder;
  return this._disabled
    ? EMPTY_ARR
    : filesOrder.map(function (file) {
      return origObj ? files[file] : copyFileObj(files[file]);
    });
};

proto.writeFile = function (file, data) {
  if (this._disabled || !file || typeof file !== 'string') {
    return;
  }

  var self = this;
  var cache = self._cache;
  var fileData = cache.files[file];
  var hasChanged = true;
  data = typeof data == 'string' ? data : '';
  if (!fileData) {
    fileData = cache.files[file] = {
      index: ++cache.maxIndex,
      name: file
    };
    cache.properties.filesOrder.push(file);
    self._writeProperties();
  } else if (fileData.data === data) {
    hasChanged = false;
  }
  fileData.data = data;
  self._writeFile(file);
  return hasChanged;
};

proto.updateFile = function (file, data) {
  return !this._disabled && this.existsFile(file) && this.writeFile(file, data);
};

proto.readFile = function (file) {
  file = !this._disabled && file && this._cache.files[file];
  return file && file.data;
};

function removeFile(self, file) {
  var files = self._cache.files;
  file = !self._disabled && file && files[file];
  if (!file) {
    return;
  }
  var filesOrder = self._cache.properties.filesOrder;
  filesOrder.splice(filesOrder.indexOf(file.name), 1);
  self.recycleBin.recycle(file.name, file.data);
  delete files[file.name];
  clearTimeout(file._timeout);
  file._waiting = false;
  var filePath = self._getFilePath(file);
  var backupPath = self._getFilePath(file, true);
  queueFileOperation(file, function (next) {
    withPathLocks([filePath, backupPath], function (release) {
      fs.unlink(filePath, function (err) {
        if (err && err.code !== 'ENOENT') {
          logger.error(err);
          release();
          return next();
        }
        fs.unlink(backupPath, function (err) {
          if (err && err.code !== 'ENOENT') {
            logger.error(err);
          }
          release();
          next();
        });
      });
    });
  });
  return true;
}

proto.removeFile = function (file) {
  if (removeFile(this, file)) {
    this._writeProperties();
    return true;
  }
};

proto.removeGroup = function(groupName) {
  if (!isGroup(groupName)) {
    return;
  }
  var self = this;
  var filesOrder = self._cache.properties.filesOrder;
  var index = filesOrder.indexOf(groupName) + 1;
  if (!index) {
    return;
  }
  var result = [groupName];
  for (var len = filesOrder.length; index < len; index++) {
    var file = filesOrder[index];
    if (isGroup(file)) {
      break;
    }
    result.push(file);
  }
  result.forEach(function(file) {
    removeFile(self, file);
  });
  this._writeProperties();
  return result;
};

proto.renameFile = function (file, newFile) {
  var self = this;
  var cache = self._cache;
  if (
    this._disabled ||
    !newFile ||
    !(file = cache.files[file]) ||
    cache.files[newFile]
  ) {
    return;
  }
  var filesOrder = self._cache.properties.filesOrder;
  filesOrder[filesOrder.indexOf(file.name)] = newFile;
  var path = self._getFilePath(file);
  var backupPath = self._getFilePath(file, true);
  delete cache.files[file.name];
  file.name = newFile;
  cache.files[newFile] = file;
  var newPath = self._getFilePath(file);
  var newBackupPath = self._getFilePath(file, true);
  queueFileOperation(file, function (next) {
    withPathLocks([path, backupPath, newPath, newBackupPath], function (release) {
      fs.rename(path, newPath, function (err) {
        if (err) {
          logger.error(err);
          release();
          return next();
        }
        fs.rename(backupPath, newBackupPath, function (err) {
          if (err && err.code !== 'ENOENT') {
            logger.error(err);
          }
          release();
          next();
        });
      });
    });
  });
  self._writeProperties();
  return true;
};

proto.moveGroupToTop = function(name) {
  var filesOrder = this._cache.properties.filesOrder;
  var index = filesOrder.indexOf(name);
  if (index === -1) {
    return;
  }
  var groupName;
  for (var i = 0; i < index; i++) {
    groupName = filesOrder[i];
    if (isGroup(groupName)) {
      return this.moveTo(name, groupName, true, true);
    }
  }
};

proto.moveToGroup = function(name, groupName, isTop) {
  if (!groupName) {
    return;
  }
  var filesOrder = this._cache.properties.filesOrder;
  var index = filesOrder.indexOf(name);
  if (index === -1 || filesOrder.indexOf(groupName) === -1) {
    return;
  }
  filesOrder.splice(index, 1);
  index = filesOrder.indexOf(groupName) + 1;
  if (isTop) {
    filesOrder.splice(index, 0, name);
  } else {
    for (var len = filesOrder.length; index < len; index++) {
      if (isGroup(filesOrder[index])) {
        break;
      }
    }
    filesOrder.splice(index, 0, name);
  }
  this._writeProperties();
  return true;
};

proto.getGroupName = function(name) {
  var filesOrder = this._cache.properties.filesOrder;
  var i = filesOrder.indexOf(name);
  if (i !== -1) {
    for (; i >=0; i--) {
      name = filesOrder[i];
      if (isGroup(name)) {
        return name;
      }
    }
  }
};

proto.moveTo = function (fromName, toName, group, toTop) {
  var filesOrder = this._cache.properties.filesOrder;
  var fromIndex = filesOrder.indexOf(fromName);
  if (this._disabled || fromIndex === -1) {
    return false;
  }
  var toIndex = filesOrder.indexOf(toName);
  if (toIndex === -1 || fromIndex === toIndex) {
    return false;
  }
  if (group && isGroup(fromName)) {
    var files = this._cache.files;
    var children = [fromName];
    var len = filesOrder.length;
    for (var i = fromIndex + 1; i < len; i++) {
      var name = files[filesOrder[i]].name;
      if (isGroup(name)) {
        break;
      }
      children.push(name);
    }
    if (fromIndex < toIndex && isGroup(toName)) {
      for (; toIndex < len; toIndex++) {
        if (isGroup(filesOrder[toIndex + 1])) {
          break;
        }
      }
    }
    len = children.length;
    if (len > 1 && fromIndex < toIndex) {
      toIndex = Math.max(0, toIndex - len + 1);
    }
    filesOrder.splice(fromIndex, len);
    children.unshift(toIndex, 0);
    filesOrder.splice.apply(filesOrder, children);
  } else if (toTop || isGroup(fromName) || !isGroup(toName) || this.getGroupName(fromName) === toName) {
    filesOrder.splice(fromIndex, 1);
    filesOrder.splice(toIndex, 0, fromName);
  } else {
    filesOrder.splice(fromIndex, 1);
    filesOrder.splice(fromIndex > toIndex ? toIndex + 1 : toIndex, 0, fromName);
  }
  this._writeProperties();
  return true;
};

proto.setProperty = function (name, value) {
  if (!this._disabled) {
    this._cache.properties[name] = value;
    this._writeProperties();
  }
};

proto.hasProperty = function (name) {
  return !this._disabled && name in this._cache.properties;
};

proto.setProperties = function (obj) {
  if (this._disabled || !obj) {
    return;
  }

  var props = this._cache.properties;
  Object.keys(obj).forEach(function (key) {
    props[key] = obj[key];
  });
  this._writeProperties();
  return true;
};

proto.getProperty = function (name) {
  return this._disabled ? null : this._cache.properties[name];
};

proto.removeProperty = function (name) {
  if (!this._disabled && this.hasProperty(name) && name !== 'filesOrder') {
    delete this._cache.properties[name];
    this._writeProperties();
  }
};

module.exports = Storage;
