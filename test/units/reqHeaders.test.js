var util = require('../util.test');
var config = require('../config.test');

function checkHeaderLines(path, expected, https) {
  var origin = https ? 'https://header-lines.w2.org' : 'http://127.0.0.1:' + config.serverPort;
  util.request({
    url: origin + '/request-header-lines/' + path,
    rejectUnauthorized: false,
    headers: {
      'X-Test-App-Id': ['demo', 'demo'],
      'X-Test-Value': ['a, b', 'c']
    }
  }, function(res, rawHeaders) {
    res.statusCode.should.equal(200);
    rawHeaders.should.be.Array();
    var appIds = [];
    var values = [];
    for (var i = 0; i < rawHeaders.length; i += 2) {
      var name = rawHeaders[i].toLowerCase();
      if (name === 'x-test-app-id') {
        appIds.push(rawHeaders[i + 1]);
      } else if (name === 'x-test-value') {
        values.push(rawHeaders[i + 1]);
      }
    }
    appIds.should.eql(expected);
    values.should.eql(path === 'default' ? ['a, b, c'] : ['a, b', 'c']);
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

  checkHeaderLines('default', ['demo, demo']);
  checkHeaderLines('preserve', ['demo', 'demo']);
  checkHeaderLines('replace', ['demo, demo']);
  checkHeaderLines('delete', []);
  checkHeaderLines('default', ['demo, demo'], true);
  checkHeaderLines('preserve', ['demo', 'demo'], true);
};
