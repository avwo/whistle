var win = typeof window === 'undefined' ? {} : window;
var request =
  win.requestAnimationFrame ||
  win.webkitRequestAnimationFrame ||
  win.mozRequestAnimationFrame ||
  win.oRequestAnimationFrame ||
  win.msRequestAnimationFrame;
var cancel =
  win.cancelAnimationFrame ||
  win.webkitCancelAnimationFrame ||
  win.mozCancelAnimationFrame ||
  win.oCancelAnimationFrame ||
  win.msCancelAnimationFrame;

exports.raf = request
  ? request.bind(win)
  : function (callback) {
    return win.setTimeout(callback, 1000 / 60);
  };
exports.caf = cancel
  ? cancel.bind(win)
  : function (id) {
    win.clearTimeout(id);
  };
