
var exports = {};
var module = { exports: exports };

;(function() {
  var self = null;
  try {
    (function() {
      /*sourcecode*/
    })();
  } catch (e) {
    setTimeout(function() {
      throw e;
    }, 20);
  }
})();

;(function() {
  !function(t){function r(n){if(e[n])return e[n].exports;var o=e[n]={exports:{},id:n,loaded:!1};return t[n].call(o.exports,o,o.exports,r),o.loaded=!0,o.exports}var e={};return r.m=t,r.c=e,r.p="",r(0)}([function(t,r,e){"use strict";function n(t){try{return c(t)}catch(r){}}var o,a,c=e(1).toByteArray,u=e(2).Base64.decode;if(self.TextDecoder){try{o=new self.TextDecoder("GB18030",{fatal:!0})}catch(i){}try{a=new self.TextDecoder("utf-8",{fatal:!0})}catch(i){}}self.getText=function(t){var r=t&&n(t);if(!r)return"";if(a)try{return a.decode(r)}catch(e){}if(o)try{return o.decode(r)}catch(e){}try{return u(t)}catch(e){}return""}},function(t,r){"use strict";function e(t){var r=t.length;if(r%4>0)throw new Error("Invalid string. Length must be a multiple of 4");var e=t.indexOf("=");-1===e&&(e=r);var n=e===r?0:4-e%4;return[e,n]}function n(t){var r=e(t),n=r[0],o=r[1];return 3*(n+o)/4-o}function o(t,r,e){return 3*(r+e)/4-e}function a(t){var r,n,a=e(t),c=a[0],u=a[1],i=new d(o(t,c,u)),f=0,s=u>0?c-4:c;for(n=0;s>n;n+=4)r=h[t.charCodeAt(n)]<<18|h[t.charCodeAt(n+1)]<<12|h[t.charCodeAt(n+2)]<<6|h[t.charCodeAt(n+3)],i[f++]=r>>16&255,i[f++]=r>>8&255,i[f++]=255&r;return 2===u&&(r=h[t.charCodeAt(n)]<<2|h[t.charCodeAt(n+1)]>>4,i[f++]=255&r),1===u&&(r=h[t.charCodeAt(n)]<<10|h[t.charCodeAt(n+1)]<<4|h[t.charCodeAt(n+2)]>>2,i[f++]=r>>8&255,i[f++]=255&r),i}function c(t){return f[t>>18&63]+f[t>>12&63]+f[t>>6&63]+f[63&t]}function u(t,r,e){for(var n,o=[],a=r;e>a;a+=3)n=(t[a]<<16&16711680)+(t[a+1]<<8&65280)+(255&t[a+2]),o.push(c(n));return o.join("")}function i(t){for(var r,e=t.length,n=e%3,o=[],a=16383,c=0,i=e-n;i>c;c+=a)o.push(u(t,c,c+a>i?i:c+a));return 1===n?(r=t[e-1],o.push(f[r>>2]+f[r<<4&63]+"==")):2===n&&(r=(t[e-2]<<8)+t[e-1],o.push(f[r>>10]+f[r>>4&63]+f[r<<2&63]+"=")),o.join("")}r.byteLength=n,r.toByteArray=a,r.fromByteArray=i;for(var f=[],h=[],d="undefined"!=typeof Uint8Array?Uint8Array:Array,s="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",A=0,l=s.length;l>A;++A)f[A]=s[A],h[s.charCodeAt(A)]=A;h["-".charCodeAt(0)]=62,h["_".charCodeAt(0)]=63},function(t,r,e){var n,o;(function(e){!function(r,e){t.exports=e(r)}("undefined"!=typeof self?self:"undefined"!=typeof window?window:"undefined"!=typeof e?e:this,function(e){"use strict";e=e||{};var a,c=e.Base64,u="2.6.4",i="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",f=function(t){for(var r={},e=0,n=t.length;n>e;e++)r[t.charAt(e)]=e;return r}(i),h=String.fromCharCode,d=function(t){if(t.length<2){var r=t.charCodeAt(0);return 128>r?t:2048>r?h(192|r>>>6)+h(128|63&r):h(224|r>>>12&15)+h(128|r>>>6&63)+h(128|63&r)}var r=65536+1024*(t.charCodeAt(0)-55296)+(t.charCodeAt(1)-56320);return h(240|r>>>18&7)+h(128|r>>>12&63)+h(128|r>>>6&63)+h(128|63&r)},s=/[\uD800-\uDBFF][\uDC00-\uDFFFF]|[^\x00-\x7F]/g,A=function(t){return t.replace(s,d)},l=function(t){var r=[0,2,1][t.length%3],e=t.charCodeAt(0)<<16|(t.length>1?t.charCodeAt(1):0)<<8|(t.length>2?t.charCodeAt(2):0),n=[i.charAt(e>>>18),i.charAt(e>>>12&63),r>=2?"=":i.charAt(e>>>6&63),r>=1?"=":i.charAt(63&e)];return n.join("")},p=e.btoa&&"function"==typeof e.btoa?function(t){return e.btoa(t)}:function(t){if(t.match(/[^\x00-\xFF]/))throw new RangeError("The string contains invalid characters.");return t.replace(/[\s\S]{1,3}/g,l)},y=function(t){return p(A(String(t)))},g=function(t){return t.replace(/[+\/]/g,function(t){return"+"==t?"-":"_"}).replace(/=/g,"")},C=function(t,r){return r?g(y(t)):y(t)},x=function(t){return C(t,!0)};e.Uint8Array&&(a=function(t,r){for(var e="",n=0,o=t.length;o>n;n+=3){var a=t[n],c=t[n+1],u=t[n+2],f=a<<16|c<<8|u;e+=i.charAt(f>>>18)+i.charAt(f>>>12&63)+("undefined"!=typeof c?i.charAt(f>>>6&63):"=")+("undefined"!=typeof u?i.charAt(63&f):"=")}return r?g(e):e});var v,B=/[\xC0-\xDF][\x80-\xBF]|[\xE0-\xEF][\x80-\xBF]{2}|[\xF0-\xF7][\x80-\xBF]{3}/g,b=function(t){switch(t.length){case 4:var r=(7&t.charCodeAt(0))<<18|(63&t.charCodeAt(1))<<12|(63&t.charCodeAt(2))<<6|63&t.charCodeAt(3),e=r-65536;return h((e>>>10)+55296)+h((1023&e)+56320);case 3:return h((15&t.charCodeAt(0))<<12|(63&t.charCodeAt(1))<<6|63&t.charCodeAt(2));default:return h((31&t.charCodeAt(0))<<6|63&t.charCodeAt(1))}},F=function(t){return t.replace(B,b)},w=function(t){var r=t.length,e=r%4,n=(r>0?f[t.charAt(0)]<<18:0)|(r>1?f[t.charAt(1)]<<12:0)|(r>2?f[t.charAt(2)]<<6:0)|(r>3?f[t.charAt(3)]:0),o=[h(n>>>16),h(n>>>8&255),h(255&n)];return o.length-=[0,0,2,1][e],o.join("")},m=e.atob&&"function"==typeof e.atob?function(t){return e.atob(t)}:function(t){return t.replace(/\S{1,4}/g,w)},S=function(t){return m(String(t).replace(/[^A-Za-z0-9\+\/]/g,""))},U=function(t){return F(m(t))},j=function(t){return String(t).replace(/[-_]/g,function(t){return"-"==t?"+":"/"}).replace(/[^A-Za-z0-9\+\/]/g,"")},D=function(t){return U(j(t))};e.Uint8Array&&(v=function(t){return Uint8Array.from(S(j(t)),function(t){return t.charCodeAt(0)})});var O=function(){var t=e.Base64;return e.Base64=c,t};if(e.Base64={VERSION:u,atob:S,btoa:p,fromBase64:D,toBase64:C,utob:A,encode:C,encodeURI:x,btou:F,decode:D,noConflict:O,fromUint8Array:a,toUint8Array:v},"function"==typeof Object.defineProperty){var E=function(t){return{value:t,enumerable:!1,writable:!0,configurable:!0}};e.Base64.extendString=function(){Object.defineProperty(String.prototype,"fromBase64",E(function(){return D(this)})),Object.defineProperty(String.prototype,"toBase64",E(function(t){return C(this,t)})),Object.defineProperty(String.prototype,"toBase64URI",E(function(){return C(this,!0)}))}}return e.Meteor&&(Base64=e.Base64),"undefined"!=typeof t&&t.exports?t.exports.Base64=e.Base64:(n=[],o=function(){return e.Base64}.apply(r,n),!(void 0!==o&&(t.exports=o))),{Base64:e.Base64}})}).call(r,function(){return this}())}]);

  var getText = function(obj) {
    return self.getText(obj.base64);
  };
  var parseJson = function(str) {
    if (!str || !/^(?:\{[\s\S]*\}|\[[\s\S]*\])$/) {
      return;
    }
    try {
      return JSON.parse(str);
    } catch (e) {}
  };

  var defineProps = function (obj) {
    if (Object.defineProperties) {
      var body, json;
      var getBody = function () {
        if (body === undefined) {
          body = getText(obj);
        }
        return body;
      };
      Object.defineProperties(obj, {
        body: {  get: getBody  },
        json: {
          get: function () {
            if (json === undefined) {
              json = parseJson(getBody()) || null;
            }
            return json;
          }
        }
      });
    } else {
      obj.body = getText(obj) || '';
      obj.json = parseJson(obj) || null;
    }
    return obj;
  };
  var handle = module.exports;
  if (typeof handle !== 'function') {
    handle = null;
  }

  self.onmessage = function(e) {
    var data = handle && e.data;
    var id = data && data.id;
    if (!id) {
      return;
    }
    data.res = defineProps(data.res || {});
    data.req = defineProps(data.req || {});
    data.req.headers = data.req.headers || {};
    data.res.headers = data.res.headers || {};
    handle(data, function(result) {
      result && self.postMessage({
        id: id,
        plugin: '$PLUGIN_NAME',
        data: result
      });
    });
  };
})();

self.postMessage(true);

