var fs = require('fs');
var path = require('path');
var parseUrl = require('../../lib/util/parse-url');
var zlib = require('../../lib/util/zlib');
var ReplaceStringTransform = require('../../lib/util/replace-string-transform');
var util = require('../../lib/util');

var delims = ['<', '>', '"', '`', ' '];
var unwise = ['{', '}', '|', '\\', '^', '`'].concat(delims);
var autoEscape = ['\''].concat(unwise).join('');
var emptyGzipContent = fs.readFileSync(path.join(__dirname, '../assets/files/empty.txt'));
var testGzipContent = fs.readFileSync(path.join(__dirname, '../assets/files/test.txt'));

function replaceChunks(str, value, chunks, expected) {
  var transform = new ReplaceStringTransform(str, value);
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
};

