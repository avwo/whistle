var crypto = require('crypto');
var net = require('net');
var tls = require('tls');
var forge = require('node-forge');
var LRU = require('lru-cache');

var pki = forge.pki;

module.exports = function createBoringssl(ca) {
  var getDomain = ca.getDomain;
  var createSelfCertObject = ca.createSelfCertObject;
  var createSerialNumber = ca.createSerialNumber;
  var getRootKey = ca.getRootKey;
  var getRootCrt = ca.getRootCrt;
  var remoteCerts = ca.remoteCerts;
  var getCacheCert = ca.getCacheCert;
  var cachePairs = ca.cachePairs;
  var createSecureContext = ca.createSecureContext;

  var boringsslCerts = new LRU({ max: 1000, maxAge: 10 * 60 * 1000 });
  var boringsslContexts = new LRU({ max: 1000, maxAge: 10 * 60 * 1000 });
  var pendingBoringssl = {};

  function fetchRemoteChain(hostname, callback) {
    var pending = pendingBoringssl[hostname];
    if (pending) {
      return pending.push(callback);
    }
    pendingBoringssl[hostname] = [callback];
    var done;
    var finish = function(chain) {
      if (done) {
        return;
      }
      done = true;
      var list = pendingBoringssl[hostname];
      delete pendingBoringssl[hostname];
      list.forEach(function(cb) {
        cb(chain || null);
      });
    };
    var socket;
    try {
      var isIP = net.isIP(hostname);
      socket = tls.connect({
        host: hostname,
        port: 443,
        servername: isIP ? null : hostname,
        rejectUnauthorized: false
      }, function() {
        try {
          var cert = socket.getPeerCertificate(true);
          var pems = [];
          var seen = {};
          var cur = cert;
          while (cur && cur.raw) {
            var hex = cur.raw.toString('hex');
            if (seen[hex]) {
              break;
            }
            seen[hex] = 1;
            var b64 = cur.raw.toString('base64');
            var body = (b64.match(/.{1,64}/g) || []).join('\n');
            pems.push(
              '-----BEGIN CERTIFICATE-----\n' + body + '\n-----END CERTIFICATE-----\n'
            );
            cur = cur.issuerCertificate;
          }
          socket.end();
          finish(pems.length ? pems.join('') : null);
        } catch (e) {
          socket.destroy();
          finish(null);
        }
      });
      socket.on('error', function() {
        finish(null);
      });
      socket.setTimeout(5000, function() {
        socket.destroy();
        finish(null);
      });
    } catch (e) {
      finish(null);
    }
  }

  // Build the chain [badLeaf, upstream real chain] used by the Apple libboringssl
  // certificate-chain parsing flaw (enable://boringssl).
  function createBoringsslCert(hostname, remoteChain) {
    var badSerial = '01' + crypto.randomBytes(40).toString('hex');
    var badCert = createSelfCertObject(hostname, badSerial, false);
    var chain = pki.certificateToPem(badCert);
    if (remoteChain) {
      chain += remoteChain;
    } else {
      // Fallback when the upstream certificate could not be fetched.
      var goodCert = createSelfCertObject(
        hostname,
        createSerialNumber(hostname),
        false
      );
      chain += pki.certificateToPem(goodCert) + pki.certificateToPem(getRootCrt());
    }
    return {
      key: pki.privateKeyToPem(getRootKey()),
      cert: chain
    };
  }

  function getCertificate(hostname) {
    var cacheKey = hostname + '?';
    var cert = getCacheCert(cacheKey);
    if (!cert) {
      // load-cert 以 SNI 全域名为键写入 remoteCerts，
      // 这里拿到的是 getDomain 归一化后的通配域，需要回退查找
      var remote = remoteCerts.get(hostname);
      if (!remote && hostname[0] === '*') {
        var suffix = hostname.substring(1);
        var keys = remoteCerts.keys();
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          if (
            key.length > suffix.length &&
            key.slice(-suffix.length) === suffix
          ) {
            remote = remoteCerts.get(key);
            break;
          }
        }
      }
      cert = createBoringsslCert(hostname, remote);
      // 仅缓存命中远端证书的结果，fallback 证书不缓存，
      // 保证 remoteCerts 变化后下次握手能取到新证书
      if (remote) {
        cachePairs.set(cacheKey, cert);
      }
    }
    return cert;
  }

  function createContext(pair) {
    if (!pair._ctx) {
      try {
        pair._ctx = createSecureContext(pair);
      } catch (e) {}
    }
    return pair._ctx;
  }

  function SNICallback(servername, cb) {
    var ctx = boringsslContexts.get(servername);
    if (ctx) {
      return cb(null, ctx);
    }
    var hostname = getDomain(servername);
    // 缓存已生成的证书对（含 fallback），避免过期重建时重复 forge 签名；
    // fallback 也入缓存做 10 分钟负缓存，防止上游不可达时的失败风暴
    var pair = boringsslCerts.get(servername);
    if (pair) {
      ctx = createContext(pair);
      if (ctx) {
        boringsslContexts.set(servername, ctx);
      }
      return cb(null, ctx);
    }
    fetchRemoteChain(servername, function(remoteChain) {
      pair = createBoringsslCert(hostname, remoteChain);
      var context = createContext(pair);
      boringsslCerts.set(servername, pair);
      if (context) {
        boringsslContexts.set(servername, context);
      }
      cb(null, context);
    });
  }

  return {
    getCertificate: getCertificate,
    SNICallback: SNICallback
  };
};
