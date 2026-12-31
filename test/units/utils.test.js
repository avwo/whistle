var fs = require('fs');
var path = require('path');
var assert = require('assert');
var common = require('../../lib/util/common');
var parseUrl = require('../../lib/util/parse-url');
var zlib = require('../../lib/util/zlib');
var ReplaceStringTransform = require('../../lib/util/replace-string-transform');
var util = require('../../lib/util');

var delims = ['<', '>', '"', '`', ' '];
var unwise = ['{', '}', '|', '\\', '^', '`'].concat(delims);
var autoEscape = ['\''].concat(unwise).join('');
var emptyGzipContent = fs.readFileSync(path.join(__dirname, '../assets/files/empty.txt'));
var testGzipContent = fs.readFileSync(path.join(__dirname, '../assets/files/test.txt'));

function replaceChunks(str, value, chunks, expected, isSSE) {
  var transform = new ReplaceStringTransform(str, value, isSSE);
  var result = '';
  transform.on('data', function(data) {
    result += data;
  });
  transform.on('end', function() {
    result.should.be.equal(expected);
  });
  chunks.forEach(function(chunk) {
    transform.write(chunk);
  });
  transform.end();
}

function getResCookies(cookies) {
  var data = {};
  util.setResCookies(data, cookies, {});
  return data.headers['set-cookie'];
}


module.exports = function() {
  var source = Object.create({ inherited: true });
  source.constructor = 'constructor';
  source.hasOwnProperty = 'own';
  Object.defineProperty(source, '__proto__', { value: 'proto', enumerable: true });
  var copy = common.createObj(source);
  assert.strictEqual(Object.getPrototypeOf(copy), null);
  assert.deepStrictEqual(Object.keys(copy).sort(), ['__proto__', 'constructor', 'hasOwnProperty']);
  assert.strictEqual(copy.__proto__, 'proto');
  assert.strictEqual(copy.constructor, 'constructor');
  assert.strictEqual(copy.hasOwnProperty, 'own');
  assert.deepStrictEqual(common.createObj(copy), copy);
  assert.deepStrictEqual(Object.keys(common.createObj()), []);

  var h2Headers = { te: 'trailers', 'x-test': ['a', 'b'] };
  [
    'connection', 'upgrade', 'host', 'http2-settings',
    'keep-alive', 'proxy-connection', 'transfer-encoding'
  ].forEach(function(name) {
    Object.defineProperty(h2Headers, name, {
      enumerable: true,
      get: function() {
        throw new Error('Unexpected access to ' + name);
      }
    });
  });
  assert.deepStrictEqual(util.formatH2Headers(h2Headers), {
    te: 'trailers',
    'x-test': ['a', 'b']
  });
  h2Headers.te = 'gzip';
  assert.deepStrictEqual(util.formatH2Headers(h2Headers), { 'x-test': ['a', 'b'] });

  var json = '{"items":[1,true,null],"__proto__":{"safe":1}}';
  assert.deepStrictEqual(common.parseRawJson(json), JSON.parse(json));
  assert.deepStrictEqual(common.parseRawJson('{value:\'test\', items:[1,2,],}'), {
    value: 'test',
    items: [1, 2]
  });
  assert.strictEqual(common.parseRawJson('{invalid'), undefined);
  var warn = console.warn;
  var warnings = 0;
  try {
    console.warn = function() {
      ++warnings;
    };
    assert.strictEqual(common.parseRawJson('"\u2028\u2029"'), '\u2028\u2029');
  } finally {
    console.warn = warn;
  }
  assert.strictEqual(warnings, 0);
  assert.deepStrictEqual(common.parseRawJson('{\u2028"a":1\u2029}'), { a: 1 });

  var path = '/$%^{}?{{}}嗖嗖嗖' + autoEscape;
  var options = parseUrl('http://www.qq.com:8888' + path + '#hash' + autoEscape);
  options.path.should.be.equal(path);
  options.port.should.be.equal('8888');
  options.host.should.be.equal('www.qq.com:8888');
  options.hostname.should.be.equal('www.qq.com');
  options.pathname.should.be.equal(path.replace(/[\?#].*$/, ''));
  options.protocol.should.be.equal('http:');
  options = parseUrl('http://www.qq.com' + path + '#hash' + autoEscape);
  options.path.should.be.equal(path);
  (options.port + '').should.be.equal('null');
  options.host.should.be.equal('www.qq.com');
  options.hostname.should.be.equal('www.qq.com');
  options.pathname.should.be.equal(path.replace(/[\?#].*$/, ''));
  options.protocol.should.be.equal('http:');
  zlib.gunzip(emptyGzipContent, function(err, content) {
    content.length.should.be.equal(0);
  });
  zlib.gunzip(testGzipContent, function(err, content) {
    (content + '').should.be.equal('test');
  });
  replaceChunks('test', 'abc', ['12te', 'st3'], '12abc3');
  replaceChunks('aa', 'X', ['aaa', 'a'], 'XX');
  replaceChunks('--', '+', ['x---', '-y'], 'x++y');
  replaceChunks('\n\n', '<br>', ['a\n\n\n', '\nb'], 'a<br><br>b');
  var cookie = getResCookies({ a: { value: '', maxAge: 0 } })[0];
  cookie.should.containEql('Max-Age=0');
  cookie.should.containEql('Expires=');
  getResCookies({ a: { value: 'x', MaxAge: 0 } })[0].should.containEql('Max-Age=0');
  getResCookies({ a: { value: 'x', maxAge: 60 } })[0].should.containEql('Max-Age=60');
  getResCookies({ a: { value: 0 } })[0].should.be.equal('a=0');
  getResCookies({ a: { value: 'x' } })[0].should.be.equal('a=x');
  replaceChunks('abcdef', 'X', ['ab', 'cd'], 'abcd');
  replaceChunks('a', 'X', [Buffer.from('abc')], 'Xbc');
  replaceChunks('aba', 'X', ['ababa', 'ba'], 'XbX');
  replaceChunks('cd', '$&', ['abcdabcd', 'e'], 'ab$&ab$&e');
};

