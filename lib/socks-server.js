var net = require('net');
var EventEmitter = require('events').EventEmitter;
var util = require('util');

var VERSION = 0x05;
var AUTH_NONE = 0x00;
var CMD_CONNECT = 0x01;
var ATYP_IPV4 = 0x01;
var ATYP_DOMAIN = 0x03;
var ATYP_IPV6 = 0x04;
var REP_SUCCESS = 0x00;
var REP_GENFAIL = 0x01;
var REP_DISALLOW = 0x02;
var REP_CMDUNSUPP = 0x07;
var REP_ATYPUNSUPP = 0x08;

var BUF_AUTH_NONE = Buffer.from([VERSION, AUTH_NONE]);
var BUF_AUTH_NO_ACCEPT = Buffer.from([VERSION, 0xff]);
var BUF_REP_SUCCESS = Buffer.from([
  VERSION, REP_SUCCESS, 0x00, ATYP_IPV4, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
]);

function createReply(rep) {
  return Buffer.from([
    VERSION, rep, 0x00, ATYP_IPV4, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
  ]);
}

var BUF_REP_GENFAIL = createReply(REP_GENFAIL);
var BUF_REP_DISALLOW = createReply(REP_DISALLOW);
var BUF_REP_CMDUNSUPP = createReply(REP_CMDUNSUPP);
var BUF_REP_ATYPUNSUPP = createReply(REP_ATYPUNSUPP);

var STATE_VERSION = 0;
var STATE_NMETHODS = 1;
var STATE_METHODS = 2;
var STATE_REQ_CMD = 3;
var STATE_REQ_RSV = 4;
var STATE_REQ_ATYP = 5;
var STATE_REQ_DSTADDR = 6;
var STATE_REQ_DSTADDR_VARLEN = 7;
var STATE_REQ_DSTPORT = 8;

var CLOSE_TIMEOUT = 1000;
var FINISH_TIMEOUT = 15000;

function closeSocket(socket, buf) {
  if (!socket || socket.destroyed) {
    return;
  }
  var timer;
  var clean = function() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  try {
    if (socket.writable) {
      if (buf) {
        socket.end(buf);
      } else {
        socket.end();
      }
    } else {
      socket.destroy();
      return;
    }
  } catch (e) {
    socket.destroy();
    return;
  }
  socket.once('close', clean);
  // Drain the readable side so 'close' can fire even if the peer keeps sending
  if (!socket.readableFlowing) {
    socket.resume();
  }
  timer = setTimeout(function() {
    clean();
    if (!socket.destroyed) {
      socket.destroy();
    }
  }, CLOSE_TIMEOUT);
  if (timer.unref) {
    timer.unref();
  }
}

function formatIPv6(buf) {
  var str = buf.toString('hex');
  return str.replace(/(.{4})/g, '$1:').slice(0, -1);
}

function Connection(server, socket) {
  var self = this;
  this.server = server;
  this.socket = socket;
  this.state = STATE_VERSION;
  this.authed = false;
  this.methods = null;
  this.methodsOffset = 0;
  this.cmd = 0;
  this.atyp = 0;
  this.dstAddr = null;
  this.dstAddrOffset = 0;
  this.dstPort = undefined;
  this.handled = false;
  this.stopped = false;
  this._closeTimer = null;

  this._onData = function(chunk) {
    self._handleData(chunk);
  };
  var destroy = function() {
    if (self._closeTimer) {
      clearTimeout(self._closeTimer);
      self._closeTimer = null;
    }
    if (!socket.destroyed) {
      socket.destroy();
    }
  };
  socket.on('error', destroy);
  var timeout = +server.timeout;
  if (timeout > 0) {
    socket.setTimeout(timeout, destroy);
  }
  socket.once('finish', function() {
    if (self._closeTimer) {
      clearTimeout(self._closeTimer);
    }
    self._closeTimer = setTimeout(destroy, FINISH_TIMEOUT);
    if (self._closeTimer.unref) {
      self._closeTimer.unref();
    }
    socket.setTimeout(0);
  });
  socket.on('data', this._onData);
  socket.once('close', function() {
    if (self._closeTimer) {
      clearTimeout(self._closeTimer);
      self._closeTimer = null;
    }
    self.stopped = true;
    self._reset();
  });
}

Connection.prototype._reset = function() {
  this.methods = null;
  this.methodsOffset = 0;
  this.dstAddr = null;
  this.dstAddrOffset = 0;
  this.dstPort = undefined;
};

Connection.prototype._stopParsing = function() {
  if (this.stopped) {
    return;
  }
  this.stopped = true;
  this.socket.removeListener('data', this._onData);
  this.socket.pause();
};

Connection.prototype._fail = function(repBuf) {
  if (this.handled) {
    return;
  }
  this.handled = true;
  this._stopParsing();
  closeSocket(this.socket, repBuf);
};

Connection.prototype._handleData = function(chunk) {
  if (this.stopped) {
    return;
  }
  var state = this.state;
  var i = 0;
  var len = chunk.length;
  var socket = this.socket;
  var left;
  var chunkLeft;
  var minLen;

  while (i < len) {
    switch (state) {
    case STATE_VERSION:
      if (chunk[i] !== VERSION) {
        return this._fail();
      }
      ++i;
      state = this.authed ? STATE_REQ_CMD : STATE_NMETHODS;
      break;
    case STATE_NMETHODS:
      var nmethods = chunk[i];
      if (nmethods === 0) {
        return this._fail(BUF_AUTH_NO_ACCEPT);
      }
      ++i;
      this.methods = Buffer.alloc(nmethods);
      this.methodsOffset = 0;
      state = STATE_METHODS;
      break;
    case STATE_METHODS:
      left = this.methods.length - this.methodsOffset;
      chunkLeft = len - i;
      minLen = left < chunkLeft ? left : chunkLeft;
      chunk.copy(this.methods, this.methodsOffset, i, i + minLen);
      this.methodsOffset += minLen;
      i += minLen;
      if (this.methodsOffset === this.methods.length) {
        var methods = this.methods;
        this.methods = null;
        var isNone = false;
        for (var m = 0; m < methods.length; ++m) {
          if (methods[m] === AUTH_NONE) {
            isNone = true;
            break;
          }
        }
        if (!isNone) {
          return this._fail(BUF_AUTH_NO_ACCEPT);
        }
        socket.write(BUF_AUTH_NONE);
        this.authed = true;
        state = STATE_VERSION;
      }
      break;
    case STATE_REQ_CMD:
      this.cmd = chunk[i];
      if (this.cmd !== CMD_CONNECT) {
        return this._fail(BUF_REP_CMDUNSUPP);
      }
      ++i;
      state = STATE_REQ_RSV;
      break;
    case STATE_REQ_RSV:
      ++i;
      state = STATE_REQ_ATYP;
      break;
    case STATE_REQ_ATYP:
      this.atyp = chunk[i];
      ++i;
      if (this.atyp === ATYP_IPV4) {
        this.dstAddr = Buffer.alloc(4);
        this.dstAddrOffset = 0;
        state = STATE_REQ_DSTADDR;
      } else if (this.atyp === ATYP_IPV6) {
        this.dstAddr = Buffer.alloc(16);
        this.dstAddrOffset = 0;
        state = STATE_REQ_DSTADDR;
      } else if (this.atyp === ATYP_DOMAIN) {
        this.dstAddr = null;
        state = STATE_REQ_DSTADDR_VARLEN;
      } else {
        return this._fail(BUF_REP_ATYPUNSUPP);
      }
      break;
    case STATE_REQ_DSTADDR_VARLEN:
      var domainLen = chunk[i];
      if (!domainLen) {
        return this._fail(BUF_REP_GENFAIL);
      }
      this.dstAddr = Buffer.alloc(domainLen);
      this.dstAddrOffset = 0;
      ++i;
      state = STATE_REQ_DSTADDR;
      break;
    case STATE_REQ_DSTADDR:
      left = this.dstAddr.length - this.dstAddrOffset;
      chunkLeft = len - i;
      minLen = left < chunkLeft ? left : chunkLeft;
      chunk.copy(this.dstAddr, this.dstAddrOffset, i, i + minLen);
      this.dstAddrOffset += minLen;
      i += minLen;
      if (this.dstAddrOffset === this.dstAddr.length) {
        state = STATE_REQ_DSTPORT;
      }
      break;
    case STATE_REQ_DSTPORT:
      if (this.dstPort === undefined) {
        this.dstPort = chunk[i] << 8;
        ++i;
      } else {
        this.dstPort += chunk[i];
        ++i;
        state = STATE_VERSION;
        var dstAddr;
        if (this.atyp === ATYP_IPV4) {
          dstAddr = this.dstAddr.join('.');
        } else if (this.atyp === ATYP_IPV6) {
          dstAddr = formatIPv6(this.dstAddr);
        } else {
          dstAddr = this.dstAddr.toString();
        }
        var info = {
          cmd: 'connect',
          srcAddr: socket.remoteAddress,
          srcPort: socket.remotePort,
          dstAddr: dstAddr,
          dstPort: this.dstPort
        };
        this._reset();
        this._stopParsing();
        if (i < len) {
          socket.unshift(chunk.slice(i));
        }
        var listener = this.server.listener;
        if (listener) {
          listener(info, this.accept.bind(this), this.deny.bind(this));
        } else {
          this.deny();
        }
        return;
      }
      break;
    }
  }
  this.state = state;
};

Connection.prototype.accept = function(intercept) {
  if (this.handled) {
    return;
  }
  this.handled = true;
  var socket = this.socket;
  if (!intercept || socket.destroyed || !socket.writable) {
    this._stopParsing();
    closeSocket(socket, BUF_REP_DISALLOW);
    return;
  }
  socket.write(BUF_REP_SUCCESS);
  process.nextTick(function() {
    // Only resume when a consumer is already attached (e.g. pipe), otherwise
    // the unshifted leftover data would be emitted and discarded. A 'data'
    // listener attached later resumes the stream automatically.
    if (!socket.destroyed && socket.listenerCount('data') > 0) {
      socket.resume();
    }
  });
  return socket;
};

Connection.prototype.deny = function() {
  if (this.handled) {
    return;
  }
  this.handled = true;
  this._stopParsing();
  closeSocket(this.socket, BUF_REP_DISALLOW);
};

function Server(options, listener) {
  if (!(this instanceof Server)) {
    return new Server(options, listener);
  }
  if (typeof options === 'function') {
    listener = options;
    options = undefined;
  }
  EventEmitter.call(this);
  var self = this;
  this.listener = listener;
  this._connections = 0;
  this._srv = new net.Server(function(socket) {
    if (self._connections >= self.maxConnections) {
      socket.destroy();
      return;
    }
    ++self._connections;
    socket.once('close', function() {
      --self._connections;
    });
    self._onConnection(socket);
  });
  this._srv.on('error', function(err) {
    self.emit('error', err);
  });
  this._srv.on('listening', function() {
    self.emit('listening');
  });
  this._srv.on('close', function() {
    self.emit('close');
  });
  this.maxConnections = Infinity;
  var timeout = options && +options.timeout;
  this.timeout = timeout > 0 ? timeout : 0;
  if (options && Array.isArray(options.auths)) {
    for (var i = 0; i < options.auths.length; ++i) {
      this.useAuth(options.auths[i]);
    }
  }
}
util.inherits(Server, EventEmitter);

Server.prototype._onConnection = function(socket) {
  new Connection(this, socket);
};

Server.prototype.useAuth = function(auth) {
  if (auth && auth.METHOD !== undefined && auth.METHOD !== AUTH_NONE) {
    throw new Error('Unsupported authentication handler');
  }
  return this;
};

Server.prototype.listen = function() {
  this._srv.listen.apply(this._srv, arguments);
  return this;
};

Server.prototype.address = function() {
  return this._srv.address();
};

Server.prototype.getConnections = function(cb) {
  this._srv.getConnections(cb);
};

Server.prototype.close = function(cb) {
  this._srv.close(cb);
  return this;
};

Server.prototype.ref = function() {
  this._srv.ref();
};

Server.prototype.unref = function() {
  this._srv.unref();
};

exports.Server = Server;
exports.createServer = function(options, listener) {
  return new Server(options, listener);
};
