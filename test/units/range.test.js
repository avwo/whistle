var util = require('../util.test');

module.exports = function() {
  util.request({
    uri: 'http://range1.whistlejs.com/index.html',
    headers: {
      'range': 'bytes=2-3,5-6'
    }
  }, function(res, body) {
    body.should.equal(23456);
  });
  util.request({
    url: 'http://range2.whistlejs.com/',
    headers: {
      'range': 'bytes=2-3,1-8'
    }
  }, function(res, body) {
    body.should.equal(12345678);
  });
  // range.txt has 10 bytes, `bytes=-N` asks for the last N of them
  [
    ['bytes=-3', 789, '7-9'],
    ['bytes=-5', 56789, '5-9'],
    ['bytes=-6', 456789, '4-9']
  ].forEach(function(item) {
    util.request({
      uri: 'http://range1.whistlejs.com/index.html',
      headers: {
        range: item[0]
      }
    }, function(res, body) {
      res.should.have.status(206);
      res.should.have.header('content-range', 'bytes ' + item[2] + '/10');
      body.should.equal(item[1]);
    });
  });
};
