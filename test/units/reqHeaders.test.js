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
};
