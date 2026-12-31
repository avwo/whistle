var FONT_FACE_RE = /@font-face\s*\{[\s\S]*?\}/;
var WOFF2_FONT_FACE =
  '@font-face { font-family: \'Glyphicons Halflings\'; ' +
  'src: url(\'../fonts/glyphicons-halflings-regular.woff2\') format(\'woff2\'); }';
var AMBIANCE_BG_RE = /background-image:\s*url\("data:image\/png;base64,[^"]+"\)\s*;/;

module.exports = function (source) {
  return source
    .replace(FONT_FACE_RE, WOFF2_FONT_FACE)
    .replace(AMBIANCE_BG_RE, 'background-image: none;');
};
