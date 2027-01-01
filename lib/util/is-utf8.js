var MAX_LEN = 1024 * 32;
// ASCII 白名单查表（0x00–0x7f）：0x09/0x0a/0x0d 及 0x20–0x7f 合法，其余禁止
var ASCII_OK = new Uint8Array(128);
for (var _c = 0x20; _c < 0x80; _c++) {
  ASCII_OK[_c] = 1;
}
ASCII_OK[0x09] = ASCII_OK[0x0a] = ASCII_OK[0x0d] = 1;

function isUtf8(buf, i) {
  i = i || 0;
  for (var len = Math.min(buf.length, MAX_LEN); i < len; i++) {
    var byte = buf[i];
    if (byte < 0x80) {
      if (ASCII_OK[byte]) {
        continue;
      }
      return false;
    }
    ++i;
    var byte1 = buf[i];
    if (0xc2 <= byte && byte <= 0xdf) {
      if (0x80 <= byte1 && byte1 <= 0xbf) {
        continue;
      }
      return byte1 === undefined;
    }
    ++i;
    var byte2 = buf[i];
    if (byte == 0xe0) {
      if (0xa0 <= byte1 && byte1 <= 0xbf) {
        if (0x80 <= byte2 && byte2 <= 0xbf) {
          continue;
        }
        return byte2 === undefined;
      }
      return byte1 === undefined;
    }

    if ((0xe1 <= byte && byte <= 0xec) || byte == 0xee || byte == 0xef) {
      if (0x80 <= byte1 && byte1 <= 0xbf) {
        if (0x80 <= byte2 && byte2 <= 0xbf) {
          continue;
        }
        return byte2 === undefined;
      }
      return byte1 === undefined;
    }

    if (byte == 0xed) {
      if (0x80 <= byte1 && byte1 <= 0x9f) {
        if (0x80 <= byte2 && byte2 <= 0xbf) {
          continue;
        }
        return byte2 === undefined;
      }
      return byte1 === undefined;
    }
    ++i;
    var byte3 = buf[i];
    if (byte == 0xf0) {
      if (0x90 <= byte1 && byte1 <= 0xbf) {
        if (0x80 <= byte2 && byte2 <= 0xbf) {
          if (0x80 <= byte3 && byte3 <= 0xbf) {
            continue;
          }
          return byte3 === undefined;
        }
        return byte2 === undefined;
      }
      return byte1 === undefined;
    }
    if (0xf1 <= byte && byte <= 0xf3) {
      if (0x80 <= byte1 && byte1 <= 0xbf) {
        if (0x80 <= byte2 && byte2 <= 0xbf) {
          if (0x80 <= byte3 && byte3 <= 0xbf) {
            continue;
          }
          return byte3 === undefined;
        }
        return byte2 === undefined;
      }
      return byte1 === undefined;
    }
    if (byte == 0xf4) {
      if (0x80 <= byte1 && byte1 <= 0x8f) {
        if (0x80 <= byte2 && byte2 <= 0xbf) {
          if (0x80 <= byte3 && byte3 <= 0xbf) {
            continue;
          }
          return byte3 === undefined;
        }
        return byte2 === undefined;
      }
      return byte1 === undefined;
    }

    return false;
  }
  return true;
}

module.exports = function (buf) {
  return isUtf8(buf) || (buf[0] === 0 && isUtf8(buf, 5));
};
