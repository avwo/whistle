var $ = require('jquery');

var cache = {};
var timers = {};

function reset(level, elem) {
  clearTimeout(timers[level]);
  clearTimeout(timers[level + 'Fade']);
  elem.css({ opacity: 1, transition: 'none' });
}

$(document).on('click', '.w-message', function () {
  var elem = $(this);
  reset(elem.attr('data-level'), elem);
  elem.hide();
});

function showMessage(msg, level) {
  if (level === 'warn') {
    level = 'warning';
  } else if (level === 'error') {
    level = 'danger';
  }
  var elem = cache[level];
  if (!elem) {
    elem = $('<div class="alert alert-' + level + ' w-message" data-level="' + level + '"></div>');
    cache[level] = elem;
  }
  reset(level, elem);
  elem.appendTo(document.body);
  elem.text(msg);
  elem.show();
  elem.css('marginLeft', -elem[0].offsetWidth / 2);
  timers[level] = setTimeout(function () {
    elem.css({ transition: 'opacity 2s', opacity: 0 });
    timers[level + 'Fade'] = setTimeout(function () {
      elem.hide().css({ opacity: 1, transition: 'none' });
    }, 2000);
  }, 2000);
  return elem;
}

['error', 'warn', 'info', 'success'].forEach(function (level) {
  exports[level] = function (msg) {
    return showMessage(msg, level);
  };
});
