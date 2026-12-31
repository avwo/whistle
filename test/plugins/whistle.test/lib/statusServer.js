var express = require('express');
var app = express();

module.exports = function(server, options) {
  server.on('request', app);
  app.use(function(req, res, next) {
    req.on('error', next);
    res.on('error', next);
    req.setEncoding('utf8');
    req.on('end', function() {
      res.end();
    });
    req.resume();
  });

  app.use(function(err, req, res, next) {
    res.sendStatus(500);
  });
};
