var toByteArray = require('base64-js').toByteArray;
var base64Decode = require('js-base64').Base64.decode;

var gbkDecoder;
var utf8Decoder;
if (self.TextDecoder) {
  try {
    gbkDecoder = new self.TextDecoder('GB18030', { fatal: true });
  } catch (e) {}
  try {
    utf8Decoder = new self.TextDecoder('utf-8', { fatal: true });
  } catch (e) {}
}

function base64toBytes(base64) {
  try {
    return toByteArray(base64);
  } catch (e) {}
}

self.getText = function(base64) {
  var arr = base64 && base64toBytes(base64);
  if (!arr) {
    return '';
  }
  if (utf8Decoder) {
    try {
      return utf8Decoder.decode(arr);
    } catch (e) {}
  }
  if (gbkDecoder) {
    try {
      return gbkDecoder.decode(arr);
    } catch (e) {}
  }
  try {
    return base64Decode(base64);
  } catch (e) {}
  return '';
};
