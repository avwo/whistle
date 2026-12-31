var assert = require('assert');
var EventEmitter = require('events').EventEmitter;
var inspectData = require('../../lib/inspectors/data');
var config = require('../../lib/config');
var util = require('../../lib/util');

function createCapture(headers, reqHeaders) {
  var req = new EventEmitter();
  var res = new EventEmitter();
  var proxy = new EventEmitter();
  var dest = new EventEmitter();
  var frames = [];
  var forwarded = [];
  req.headers = reqHeaders || {};
  req.method = 'POST';
  req.enable = { captureStream: true };
  req.disable = {};
  req._filters = {};
  req.rules = {};
  req._pipePluginPorts = {};
  res.write = function(chunk) {
    forwarded.push(chunk);
    return true;
  };
  res.end = function() {};
  dest.write = function() { return true; };
  dest.end = function() {};
  proxy.on('frame', function(frame) {
    frames.push(frame);
  });
  var captureData = config.captureData;
  config.captureData = true;
  try {
    inspectData.call(proxy, req, res, function() {});
  } finally {
    config.captureData = captureData;
  }
  req.emit('dest', dest);
  res.emit('src', { statusCode: 200, headers: headers });
  return { req: dest, res: res, frames: frames, forwarded: forwarded };
}

function frameText(capture) {
  return capture.frames.map(function(frame) {
    return frame.bin.toString();
  });
}

module.exports = function() {
  var endings = ['\n', '\r', '\r\n'];
  endings.forEach(function(first) {
    endings.forEach(function(second) {
      if (first === '\r' && second === '\n') {
        return;
      }
      var input = Buffer.from('one' + first + second + 'two' + first + second);
      for (var split = 1; split < input.length; split++) {
        var capture = createCapture({ 'content-type': 'text/event-stream' });
        capture.res.write(input.slice(0, split));
        capture.res.write(input.slice(split));
        assert.deepStrictEqual(frameText(capture), ['one', 'two']);
        assert.deepStrictEqual(Buffer.concat(capture.forwarded), input);
      }
    });
  });

  var separators = ['\n\n', '\n\r', '\n\r\n', '\r\r', '\r\r\n', '\r\n\n', '\r\n\r', '\r\n\r\n'];
  separators.forEach(function(first) {
    separators.forEach(function(second) {
      var capture = createCapture({ 'content-type': 'text/event-stream' });
      var input = Buffer.from('one' + first + 'two' + second);
      for (var i = 0; i < input.length; i++) {
        capture.res.write(input.slice(i, i + 1));
      }
      assert.deepStrictEqual(frameText(capture), ['one', 'two']);
    });
  });

  var mixed = createCapture({ 'content-type': 'text/event-stream' });
  mixed.res.write(Buffer.from('one\r\n\r\ntwo\n\nthree\r\rfour\n\r\n'));
  assert.deepStrictEqual(frameText(mixed), ['one', 'two', 'three', 'four']);

  var trailingCR = createCapture({ 'content-type': 'text/event-stream' });
  trailingCR.res.write(Buffer.from('one\r\r'));
  assert.deepStrictEqual(frameText(trailingCR), ['one']);
  trailingCR.res.write(Buffer.from('\ntwo\n\n'));
  assert.deepStrictEqual(frameText(trailingCR), ['one', 'two']);

  var completeCRLF = createCapture({ 'content-type': 'text/event-stream' });
  completeCRLF.res.write(Buffer.from('one\r\n\r\n'));
  completeCRLF.res.write(Buffer.from('\n\ntwo\n\n'));
  assert.deepStrictEqual(frameText(completeCRLF), ['one', 'two']);

  var singleCRLF = createCapture({ 'content-type': 'text/event-stream' });
  singleCRLF.res.write(Buffer.from('one\r\ntwo\n\n'));
  assert.deepStrictEqual(frameText(singleCRLF), ['one\r\ntwo']);

  [63, 64, 575, 576, 1599, 1600].forEach(function(length) {
    var padding = Array(length + 1).join('x');
    ['\r\n\r\n', '\r\r\n', '\n\r\n'].forEach(function(separator) {
      var capture = createCapture({ 'content-type': 'text/event-stream' });
      capture.res.write(Buffer.from(padding + separator + 'end\n\n'));
      assert.deepStrictEqual(frameText(capture), [padding, 'end']);
    });
    var split = createCapture({ 'content-type': 'text/event-stream' });
    split.res.write(Buffer.from(padding + '\r'));
    split.res.write(Buffer.from('\n\r\nend\n\n'));
    assert.deepStrictEqual(frameText(split), [padding, 'end']);
  });

  ['', '/'].forEach(function(separator) {
    var capture = createCapture({
      'content-type': 'text/event-stream',
      'x-whistle-custom-frame-separator': separator
    });
    capture.res.write(Buffer.from('one\n\n'));
    assert.deepStrictEqual(frameText(capture), ['one']);
  });

  ['', '/'].forEach(function(prefix) {
    var capture = createCapture({
      'content-type': 'text/plain',
      'x-whistle-custom-frame-separator': prefix + '%C3%A9'
    });
    var input = Buffer.from('oneétwoé');
    for (var i = 0; i < input.length; i++) {
      capture.res.write(input.slice(i, i + 1));
    }
    assert.deepStrictEqual(frameText(capture), prefix ? ['oneé', 'twoé'] : ['one', 'two']);
  });

  var large = Buffer.alloc(util.MAX_FRAME_PAYLOAD, 'x');
  var overflow = createCapture({ 'content-type': 'text/event-stream' });
  overflow.res.write(Buffer.concat([large, Buffer.from('\r\n')]));
  overflow.res.write(Buffer.from('\r\nend\n\n'));
  assert.strictEqual(frameText(overflow).slice(0, -1).join(''), large.toString());
  assert.strictEqual(frameText(overflow).slice(-1)[0], 'end');

  var custom = createCapture({
    'content-type': 'text/plain',
    'x-whistle-custom-frame-separator': 'ABCD'
  }, { 'x-whistle-custom-frame-separator': 'ABCD' });
  custom.req.write(Buffer.concat([large, Buffer.from('AB')]));
  custom.req.write(Buffer.from('CDendABCD'));
  assert.strictEqual(frameText(custom).slice(0, -1).join(''), large.toString());
  assert.strictEqual(frameText(custom).slice(-1)[0], 'end');
  assert.strictEqual(custom.frames[0].isClient, true);

  var singleByte = createCapture({
    'content-type': 'text/plain',
    'x-whistle-custom-frame-separator': '|'
  });
  singleByte.res.write(Buffer.concat([large, Buffer.from('x')]));
  singleByte.res.write(Buffer.from('end|'));
  assert.strictEqual(frameText(singleByte).join(''), large.toString() + 'xend');

  var flush = createCapture({ 'content-type': 'text/event-stream' });
  flush.res.write(Buffer.from('partial'));
  flush.res.end();
  assert.deepStrictEqual(frameText(flush), ['partial']);
};
