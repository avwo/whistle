var util = require('../util.test');
var config = require('../config.test');

function getHeaderLines(rawHeaders, name) {
  var values = [];
  for (var i = 0; i < rawHeaders.length; i += 2) {
    if (rawHeaders[i].toLowerCase() === name) {
      values.push(rawHeaders[i + 1]);
    }
  }
  return values;
}

function checkHeaderLines(path, expected, https) {
  var origin = https ? 'https://header-lines.w2.org' : 'http://127.0.0.1:' + config.serverPort;
  util.request({
    url: origin + '/request-header-lines/' + path,
    rejectUnauthorized: false,
    headers: {
      'X-Test-App-Id': ['demo', 'demo'],
      'X-Test-Value': ['a, b', 'c'],
      'User-Agent': ['first', 'second'],
      'Connection': 'close, X-Test-Hop',
      'X-Test-Hop': ['first', 'second']
    }
  }, function(res, rawHeaders) {
    res.statusCode.should.equal(200);
    rawHeaders.should.be.Array();
    getHeaderLines(rawHeaders, 'x-test-app-id').should.eql(expected);
    getHeaderLines(rawHeaders, 'x-test-value').should.eql(['a, b', 'c']);
    getHeaderLines(rawHeaders, 'user-agent').should.eql(['first']);
    getHeaderLines(rawHeaders, 'x-test-hop').should.eql(['first, second']);
  });
}

function checkProtocolHeaderLines(fromH2, toH2, action, expected, cleartext) {
  var host = cleartext ? 'h2c-header-lines.w2.org' : toH2 ? 'h2-header-lines.w2.org' : 'header-lines.w2.org';
  var url = (cleartext ? 'http://' : 'https://') + host + '/request-header-lines/' + action;
  var headers = {
    'x-test-app-id': ['demo', 'demo'],
    'x-test-value': ['a, b', 'c'],
    'cookie': fromH2 ? ['a=b', 'c=d'] : 'a=b; c=d'
  };
  function check(rawHeaders) {
    getHeaderLines(rawHeaders, ':method').should.eql(toH2 ? ['GET'] : []);
    getHeaderLines(rawHeaders, 'x-test-app-id').should.eql(expected);
    getHeaderLines(rawHeaders, 'x-test-value').should.eql(['a, b', 'c']);
    getHeaderLines(rawHeaders, 'cookie').should.eql(['a=b; c=d']);
    if (!fromH2 && toH2) {
      getHeaderLines(rawHeaders, 'connection').should.eql([]);
      getHeaderLines(rawHeaders, 'x-test-hop').should.eql([]);
      getHeaderLines(rawHeaders, 'content-language').should.eql(['en, fr']);
    }
  }
  if (fromH2) {
    return util.requestH2(url, headers, check);
  }
  headers.connection = 'close, X-Test-Hop';
  headers['x-test-hop'] = ['first', 'second'];
  headers['content-language'] = ['en', 'fr'];
  util.request({ url: url, headers: headers, rejectUnauthorized: false }, function (res, rawHeaders) {
    res.statusCode.should.equal(200);
    check(rawHeaders);
  });
}

module.exports = function() {
  util.request('http://reqheaders.test.whistlejs.com/index.html', function(res, data) {
    data.headers.should.have.property('x-test1', 'value1');
    data.headers.should.have.property('x-test2', 'value2');
    data.headers.should.have.property('x-testn', 'valueN');
  });

  util.request({
    method: 'post',
    url: 'https://reqheaders.test.whistlejs.com/index.html'
  }, function(res, data) {
    data.headers.should.have.property('x-test1', 'value1');
    data.headers.should.have.property('x-test2', 'value2');
    data.headers.should.have.property('x-testn', 'valueN');
  });

  checkHeaderLines('default', ['demo', 'demo']);
  checkHeaderLines('replace', ['demo, demo']);
  checkHeaderLines('delete', []);
  checkHeaderLines('default', ['demo', 'demo'], true);
  checkProtocolHeaderLines(false, true, 'default', ['demo', 'demo']);
  checkProtocolHeaderLines(true, false, 'default', ['demo', 'demo']);
  checkProtocolHeaderLines(true, true, 'default', ['demo', 'demo']);
  checkProtocolHeaderLines(true, true, 'replace', ['demo, demo']);
  checkProtocolHeaderLines(true, true, 'delete', []);
  checkProtocolHeaderLines(true, true, 'default', ['demo', 'demo'], true);
};
