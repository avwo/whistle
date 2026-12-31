var assert = require('assert');
var fs = require('fs');
var http = require('http');
var http2 = require('http2');
var https = require('https');
var os = require('os');
var path = require('path');
var tls = require('tls');

var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whistle-response-headers-'));
process.env.WHISTLE_PATH = dir;
var startWhistle = require('../index');
var cert = {
  key: fs.readFileSync(path.join(__dirname, 'assets/certs/root.key')),
  cert: fs.readFileSync(path.join(__dirname, 'assets/certs/_root.crt'))
};
var received = {};
var timeout = setTimeout(function () {
  finish(new Error('Response header tests timed out'));
}, 30000);

function listen(server) {
  return new Promise(function (resolve, reject) {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', function () {
      resolve(server.address().port);
    });
  });
}

function values(rawHeaders, name) {
  var result = [];
  for (var i = 0; i < rawHeaders.length; i += 2) {
    if (rawHeaders[i].toLowerCase() === name) {
      result.push(rawHeaders[i + 1]);
    }
  }
  return result;
}

var h1Origin = https.createServer(cert, function (req, res) {
  received[req.url] = values(req.rawHeaders, 'x-repeat');
  res.writeHead(200, [
    'Content-Length', '2',
    'X-Repeat', 'res-one',
    'x-repeat', 'res-two',
    'Set-Cookie', 'a=1',
    'Set-Cookie', 'b=2',
    'Content-Type', 'text/plain',
    'content-type', 'application/json',
    'Connection', 'close'
  ]);
  res.end('ok');
});

var h2Origin = http2.createSecureServer(cert);
h2Origin.on('stream', function (stream, headers, flags, rawHeaders) {
  var reqPath = headers[':path'];
  received[reqPath] = values(rawHeaders, 'x-repeat');
  var noBody = reqPath === '/h2-empty';
  stream.respond({
    ':status': noBody ? 204 : 200,
    'x-repeat': ['res-one', 'res-two'],
    'set-cookie': ['a=1', 'b=2'],
    'content-type': 'text/plain'
  });
  stream.end(noBody ? undefined : 'ok');
});

function connect(proxyPort, targetPort) {
  return new Promise(function (resolve, reject) {
    var host = 'localhost:' + targetPort;
    var req = http.request({
      host: '127.0.0.1',
      port: proxyPort,
      method: 'CONNECT',
      path: host,
      headers: { Host: host, 'x-whistle-policy': 'capture' },
      agent: false
    });
    req.once('connect', function (res, socket, head) {
      if (res.statusCode !== 200) {
        socket.destroy();
        return reject(new Error('CONNECT status ' + res.statusCode));
      }
      if (head.length) {
        socket.unshift(head);
      }
      resolve(socket);
    });
    req.once('error', reject);
    req.end();
  });
}

async function secureConnection(proxyPort, targetPort, protocols) {
  var socket = await connect(proxyPort, targetPort);
  return new Promise(function (resolve, reject) {
    var secure = tls.connect({
      socket: socket,
      servername: 'localhost',
      rejectUnauthorized: false,
      ALPNProtocols: protocols
    }, function () {
      resolve(secure);
    });
    secure.once('error', reject);
  });
}

async function requestH1(proxyPort, targetPort) {
  var socket = await secureConnection(proxyPort, targetPort, ['http/1.1']);
  return new Promise(function (resolve, reject) {
    var response = '';
    socket.on('data', function (chunk) {
      response += chunk.toString('latin1');
    });
    socket.once('error', reject);
    socket.once('end', function () {
      var parts = response.split('\r\n\r\n');
      var lines = parts[0].split('\r\n');
      var rawHeaders = [];
      lines.slice(1).forEach(function (line) {
        var index = line.indexOf(':');
        if (index > 0) {
          rawHeaders.push(line.slice(0, index), line.slice(index + 1).trim());
        }
      });
      resolve({ status: lines[0], rawHeaders: rawHeaders, body: parts.slice(1).join('\r\n\r\n') });
    });
    socket.write('GET /h1-to-h1 HTTP/1.1\r\nHost: localhost:' + targetPort +
      '\r\nX-Repeat: req-one\r\nx-repeat: req-two\r\nConnection: close\r\n\r\n');
  });
}

async function requestH2(proxyPort, targetPort, reqPath) {
  var socket = await secureConnection(proxyPort, targetPort, ['h2', 'http/1.1']);
  assert.strictEqual(socket.alpnProtocol, 'h2');
  var client = http2.connect('https://localhost:' + targetPort, {
    createConnection: function () { return socket; }
  });
  return new Promise(function (resolve, reject) {
    client.once('error', reject);
    var stream = client.request({
      ':method': 'GET',
      ':path': reqPath,
      ':authority': 'localhost:' + targetPort,
      'x-repeat': ['req-one', 'req-two']
    });
    var result;
    var body = '';
    stream.once('response', function (headers, flags, rawHeaders) {
      result = { status: headers[':status'], rawHeaders: rawHeaders };
    });
    stream.on('data', function (chunk) { body += chunk; });
    stream.once('error', reject);
    stream.once('end', function () {
      client.close();
      result.body = body;
      resolve(result);
    });
    stream.end();
  });
}

async function main() {
  var h1Port = await listen(h1Origin);
  var h2Port = await listen(h2Origin);
  var proxy = http.createServer();
  var proxyPort = await listen(proxy);
  await new Promise(function (resolve) {
    startWhistle({
      server: proxy,
      mode: 'capture|http2',
      noGlobalPlugins: true,
      disableInstaller: true,
      rules: {
        Default: 'localhost host://127.0.0.1\nlocalhost:' + h1Port + ' disable://httpsH2\n' +
          'localhost:' + h2Port + '/h2-rule resHeaders://(x-repeat=override)'
      }
    }, resolve);
  });

  var cases = [
    ['/h1-to-h1', function () { return requestH1(proxyPort, h1Port); }, 'HTTP/1.1 200 OK', 'ok'],
    ['/h2-to-h1', function () { return requestH2(proxyPort, h1Port, '/h2-to-h1'); }, 200, 'ok'],
    ['/h2-to-h2', function () { return requestH2(proxyPort, h2Port, '/h2-to-h2'); }, 200, 'ok'],
    ['/h2-rule', function () { return requestH2(proxyPort, h2Port, '/h2-rule'); }, 200, 'ok'],
    ['/h2-empty', function () { return requestH2(proxyPort, h2Port, '/h2-empty'); }, 204, '']
  ];
  for (var i = 0; i < cases.length; i++) {
    var test = cases[i];
    var result = await test[1]();
    assert.deepStrictEqual(received[test[0]], ['req-one', 'req-two'], test[0]);
    assert.strictEqual(result.status, test[2], test[0]);
    assert.strictEqual(result.body, test[3], test[0]);
    assert.deepStrictEqual(values(result.rawHeaders, 'set-cookie'), ['a=1', 'b=2'], test[0]);
    assert.deepStrictEqual(values(result.rawHeaders, 'content-type'), ['text/plain'], test[0]);
    assert.deepStrictEqual(values(result.rawHeaders, 'x-repeat'),
      test[0] === '/h2-rule' ? ['override'] : ['res-one', 'res-two'], test[0]);
  }
}

function finish(err) {
  clearTimeout(timeout);
  if (err) {
    console.error(err);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(err ? 1 : 0);
}

main().then(function () { finish(); }, finish);
