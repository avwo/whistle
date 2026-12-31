var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var fse = require('fs-extra2');

var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whistle-storage-'));
process.env.WHISTLE_PATH = dir;
var common = require('../lib/util/common');
var logger = require('../lib/util/logger');
var originalCopy = common.copyFile;
var originalError = logger.error;
var originalTimeout = global.setTimeout;
var originalOutputJson = fse.outputJson;
var originalWriteFile = fs.writeFile;
var copies = [];
var errors = [];
var pausedSources = new Set();

common.copyFile = function (src, dest, callback) {
  if (pausedSources.has(src)) {
    copies.push({ src: src, dest: dest, callback: callback });
  } else {
    originalCopy(src, dest, callback);
  }
};
logger.error = function (err) {
  errors.push(err);
};
global.setTimeout = function (callback, delay) {
  return originalTimeout(callback, delay === 16000 ? 20 : delay);
};
var Storage = require('../lib/rules/storage');

function waitFor(predicate) {
  var started = Date.now();
  return new Promise(function (resolve, reject) {
    function check() {
      if (predicate()) {
        return resolve();
      }
      if (Date.now() - started > 3000) {
        return reject(new Error('Timed out waiting for storage operation'));
      }
      setTimeout(check, 5);
    }
    check();
  });
}

function nextCopy(src) {
  return waitFor(function () {
    return copies.some(function (item) { return item.src === src; });
  });
}

function releaseCopy(src, error) {
  var index = copies.findIndex(function (item) { return item.src === src; });
  assert.notStrictEqual(index, -1);
  var item = copies.splice(index, 1)[0];
  return new Promise(function (resolve, reject) {
    if (error) {
      item.callback(error);
      return resolve();
    }
    originalCopy(item.src, item.dest, function (err) {
      item.callback(err);
      err ? reject(err) : resolve();
    });
  });
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

async function testProperties() {
  var storageDir = path.join(dir, 'properties-test');
  var first = new Storage(storageDir);
  var second = new Storage(storageDir);
  var source = path.join(storageDir, 'properties');
  var backup = path.join(storageDir, '.backup', 'properties');
  pausedSources.add(source);
  first.setProperty('value', 'a longer value');
  await nextCopy(source);
  first.setProperty('value', 'short');
  second.setProperty('value', 'second instance');
  await new Promise(function (resolve) { setTimeout(resolve, 50); });
  assert.strictEqual(JSON.parse(read(source)).value, 'a longer value');
  assert.strictEqual(copies.filter(function (item) { return item.src === source; }).length, 1);
  await releaseCopy(source);
  await nextCopy(source);
  assert.strictEqual(JSON.parse(read(source)).value, 'second instance');
  await releaseCopy(source);
  await nextCopy(source);
  assert.strictEqual(JSON.parse(read(source)).value, 'short');
  await releaseCopy(source);
  await waitFor(function () { return !first._writePropertiesPending; });
  assert.strictEqual(JSON.parse(read(backup)).value, 'short');

  first.setProperty('value', 'retry');
  await nextCopy(source);
  first.setProperty('value', 'latest retry');
  var error = new Error('test backup failure');
  await releaseCopy(source, error);
  await nextCopy(source);
  assert(errors.indexOf(error) !== -1);
  await releaseCopy(source);
  await waitFor(function () { return !first._writePropertiesPending; });
  assert.strictEqual(JSON.parse(read(backup)).value, 'latest retry');

  var writeError = new Error('test write failure');
  var failWrite = true;
  fse.outputJson = function (file, value, callback) {
    if (file === source && failWrite) {
      failWrite = false;
      return process.nextTick(function () { callback(writeError); });
    }
    return originalOutputJson.apply(this, arguments);
  };
  first.setProperty('value', 'write retry');
  await waitFor(function () { return errors.indexOf(writeError) !== -1; });
  await nextCopy(source);
  await releaseCopy(source);
  await waitFor(function () { return !first._writePropertiesPending; });
  assert.strictEqual(JSON.parse(read(backup)).value, 'write retry');
  fse.outputJson = originalOutputJson;
}

async function testFiles() {
  var storageDir = path.join(dir, 'files-test');
  var storage = new Storage(storageDir);
  var source = path.join(storageDir, 'files', '0.original');
  var renamed = path.join(storageDir, 'files', '0.renamed');
  var backup = path.join(storageDir, '.backup', '0.renamed');
  pausedSources.add(source);
  pausedSources.add(renamed);
  storage.writeFile('original', 'long original');
  await nextCopy(source);
  assert(storage.renameFile('original', 'temporary'));
  assert(storage.renameFile('temporary', 'renamed'));
  storage.writeFile('renamed', 'short');
  await new Promise(function (resolve) { setTimeout(resolve, 50); });
  assert.strictEqual(read(source), 'long original');
  assert.strictEqual(fs.existsSync(renamed), false);
  await releaseCopy(source);
  await nextCopy(renamed);
  assert.strictEqual(read(renamed), 'short');
  await releaseCopy(renamed);
  await waitFor(function () {
    var file = storage._cache.files.renamed;
    return !file._pending && !file._operations;
  });
  assert.strictEqual(read(backup), 'short');
  assert.strictEqual(fs.existsSync(source), false);
  await waitFor(function () { return !storage._writePropertiesPending; });

  var second = new Storage(storageDir);
  storage.writeFile('renamed', 'long value');
  await nextCopy(renamed);
  second.writeFile('renamed', 'other');
  await new Promise(function (resolve) { setTimeout(resolve, 50); });
  assert.strictEqual(read(renamed), 'long value');
  await releaseCopy(renamed);
  await nextCopy(renamed);
  assert.strictEqual(read(renamed), 'other');
  await releaseCopy(renamed);
  await waitFor(function () { return !second._cache.files.renamed._pending; });
  assert.strictEqual(read(backup), 'other');

  storage.writeFile('renamed', 'backup retry');
  await nextCopy(renamed);
  storage.writeFile('renamed', 'latest backup retry');
  var error = new Error('test file backup failure');
  await releaseCopy(renamed, error);
  await nextCopy(renamed);
  assert(errors.indexOf(error) !== -1);
  await releaseCopy(renamed);
  await waitFor(function () { return !storage._cache.files.renamed._pending; });
  assert.strictEqual(read(backup), 'latest backup retry');

  var writeError = new Error('test file write failure');
  var failWrite = true;
  fs.writeFile = function (file, data, callback) {
    if (file === renamed && failWrite) {
      failWrite = false;
      return process.nextTick(function () { callback(writeError); });
    }
    return originalWriteFile.apply(this, arguments);
  };
  storage.writeFile('renamed', 'file write retry');
  await waitFor(function () { return errors.indexOf(writeError) !== -1; });
  await nextCopy(renamed);
  await releaseCopy(renamed);
  await waitFor(function () { return !storage._cache.files.renamed._pending; });
  assert.strictEqual(read(backup), 'file write retry');
  fs.writeFile = originalWriteFile;

  var removed = path.join(storageDir, 'files', '1.removed');
  var removedBackup = path.join(storageDir, '.backup', '1.removed');
  pausedSources.add(removed);
  storage.writeFile('removed', 'data');
  await nextCopy(removed);
  assert(storage.removeFile('removed'));
  assert.strictEqual(fs.existsSync(removed), true);
  await releaseCopy(removed);
  await waitFor(function () {
    return !fs.existsSync(removed) && !fs.existsSync(removedBackup);
  });
  assert.strictEqual(storage.existsFile('removed'), undefined);
  await waitFor(function () { return !storage._writePropertiesPending; });
}

async function main() {
  await testProperties();
  await testFiles();
}

function cleanup() {
  common.copyFile = originalCopy;
  logger.error = originalError;
  global.setTimeout = originalTimeout;
  fse.outputJson = originalOutputJson;
  fs.writeFile = originalWriteFile;
  fs.rmSync(dir, { recursive: true, force: true });
}

main().then(cleanup, function (err) {
  cleanup();
  console.error(err);
  process.exitCode = 1;
});
