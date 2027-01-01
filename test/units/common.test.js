var path = require('path');
var fs = require('fs');
var isUtf8 = require('../../lib/util/is-utf8');
var createStorage = require('../../lib/rules/storage');

var BASE_DIR = path.join(__dirname, '../assets/files/');

module.exports = function() {
  var gb2312Buf = fs.readFileSync(path.join(BASE_DIR, 'gb2312.txt'));
  var utf8Buf = fs.readFileSync(path.join(BASE_DIR, '1.txt'));
  isUtf8(gb2312Buf).should.equal(false);
  isUtf8(utf8Buf).should.equal(true);
  isUtf8(Buffer.from([0xc2, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xc2, 0x00, 0x01])).should.equal(false);
  isUtf8(Buffer.from([0xe0, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xe0, 0x80])).should.equal(false);
  isUtf8(Buffer.from([0xe0, 0xa0, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xe1, 0x80, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xed, 0x80, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xed, 0xa0])).should.equal(false);
  isUtf8(Buffer.from([0xf0, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xf0, 0x80])).should.equal(false);
  isUtf8(Buffer.from([0xf0, 0x90, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xf0, 0x90, 0x80, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xf1, 0x80, 0x80, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xf4, 0x80, 0x80, 0x00])).should.equal(false);
  isUtf8(Buffer.from([0xf4, 0x90])).should.equal(false);
  isUtf8(Buffer.from([0x61, 0xc2])).should.equal(true);
  isUtf8(Buffer.from([0x61, 0xe0])).should.equal(true);
  isUtf8(Buffer.from([0x61, 0xe0, 0xa0])).should.equal(true);
  isUtf8(Buffer.from([0x61, 0xed, 0x9f])).should.equal(true);
  isUtf8(Buffer.from([0x61, 0xf0, 0x90])).should.equal(true);
  isUtf8(Buffer.from([0x61, 0xf0, 0x90, 0x80])).should.equal(true);
  isUtf8(Buffer.from([0x61, 0xf4, 0x8f, 0xbf])).should.equal(true);
  createStorage(path.join(BASE_DIR, 'storage'));
};