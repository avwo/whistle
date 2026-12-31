var Transform = require('pipestream').Transform;
var util = require('util');

function ReplaceStringTransform(str, value) {
  Transform.call(this);
  this._str = str;
  this._length = this._str.length;
  this._noRest = this._length <= 1;
  this._value = value == null ? '' : value + '';
  this._rest = '';
}

util.inherits(ReplaceStringTransform, Transform);

var proto = ReplaceStringTransform.prototype;

proto._transform = function (chunk, _, callback) {
  if (chunk == null) {
    return callback(null, replace(this._rest, this._str, this._value));
  }
  if (this._noRest) {
    return callback(null, replace('' + chunk, this._str, this._value));
  }
  chunk = this._rest + chunk;
  var len = this._length;
  var minIndex = chunk.length + 1 - len;
  if (minIndex <= 0) {
    this._rest = chunk;
    return callback(null, null);
  }
  var index = minIndex;
  var first = chunk.indexOf(this._str);
  var hasMatch = first !== -1;
  if (hasMatch) {
    var last = chunk.lastIndexOf(this._str);
    // An overlapping occurrence may make the last match ineligible.
    if (first === last || chunk.indexOf(this._str, Math.max(0, last - len + 1)) === last) {
      index = last + len;
    } else if (last + len > minIndex) {
      var i = first;
      while (i !== -1) {
        index = i + len;
        i = chunk.indexOf(this._str, index);
      }
    }
    index = Math.max(minIndex, index);
  }
  this._rest = chunk.substring(index);
  chunk = chunk.substring(0, index);
  callback(null, hasMatch ? replace(chunk, this._str, this._value) : chunk || null);
};

function replace(chunk, str, value) {
  return chunk ? chunk.split(str).join(value) : null;
}

module.exports = ReplaceStringTransform;
