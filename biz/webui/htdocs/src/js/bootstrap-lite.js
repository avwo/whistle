var $ = require('jquery');

var TRANSITION_MS = 300;
var SHOW_EVENT = 'show.bs.modal';
var SHOWN_EVENT = 'shown.bs.modal';
var HIDE_EVENT = 'hide.bs.modal';
var HIDDEN_EVENT = 'hidden.bs.modal';
var backdrop;
var backdropCount = 0;

function addBackdrop() {
  if (!backdrop) {
    backdrop = $('<div class="modal-backdrop fade in"></div>').appendTo(document.body);
  }
  backdropCount++;
  $('body').addClass('modal-open');
}

function removeBackdrop() {
  if (backdropCount > 0 && --backdropCount === 0) {
    backdrop && backdrop.remove();
    backdrop = null;
    $('body').removeClass('modal-open');
  }
}

function Modal(element, options) {
  this.$element = $(element);
  this.options = options || {};
  this.isShown = false;
  this.hasBackdrop = false;
  this.timer = null;
}

Modal.prototype.show = function () {
  var self = this;
  var $el = self.$element;
  if (self.isShown) {
    return;
  }
  var event = $.Event(SHOW_EVENT);
  $el.trigger(event);
  if (event.isDefaultPrevented()) {
    return;
  }
  self.isShown = true;
  if (!$el.parent().length) {
    // Bootstrap 3 会在 show 时自动把游离弹窗挂载到 body
    $el.appendTo(document.body);
  }
  if (self.options.backdrop !== false && !self.hasBackdrop) {
    self.hasBackdrop = true;
    addBackdrop();
  }
  $el.css('display', 'block');
  if ($el.hasClass('fade')) {
    void $el[0].offsetWidth;
  }
  $el.addClass('in');
  clearTimeout(self.timer);
  self.timer = setTimeout(function () {
    self.timer = null;
    if (self.isShown) {
      $el.trigger(SHOWN_EVENT);
    }
  }, TRANSITION_MS);
};

Modal.prototype.hide = function () {
  var self = this;
  var $el = self.$element;
  if (!self.isShown) {
    return;
  }
  var event = $.Event(HIDE_EVENT);
  $el.trigger(event);
  if (event.isDefaultPrevented()) {
    return;
  }
  self.isShown = false;
  clearTimeout(self.timer);
  self.timer = null;
  $el.removeClass('in');
  var finish = function () {
    if (self.isShown) {
      return;
    }
    $el.css('display', 'none');
    if (self.hasBackdrop) {
      self.hasBackdrop = false;
      removeBackdrop();
    }
    $el.trigger(HIDDEN_EVENT);
  };
  if ($el.hasClass('fade')) {
    self.timer = setTimeout(function () {
      self.timer = null;
      finish();
    }, TRANSITION_MS);
  } else {
    finish();
  }
};

$.fn.modal = function (option) {
  return this.each(function () {
    var $el = $(this);
    var modal = $el.data('bs.modal');
    if (!modal) {
      modal = new Modal(this, typeof option === 'object' ? option : {});
      $el.data('bs.modal', modal);
    }
    if (typeof option === 'string') {
      modal[option]();
    } else if (option && option.show) {
      modal.show();
    }
  });
};

$(document)
  .on('click', '[data-dismiss="modal"]', function () {
    $(this)
      .closest('.modal')
      .modal('hide');
  })
  .on('click', function (e) {
    var $target = $(e.target);
    var $toggle = $target.closest('[data-toggle="dropdown"]');
    if ($toggle.length) {
      var $group = $toggle.parent();
      var wasOpen = $group.hasClass('open');
      closeDropdowns();
      if (!wasOpen) {
        $group.addClass('open');
        $toggle.attr('aria-expanded', 'true');
      }
      return;
    }
    if ($target.closest('.dropdown-menu').length) {
      if ($target.closest('.dropdown-menu a').length) {
        closeDropdowns();
      }
      return;
    }
    closeDropdowns();
    var $modal = $target.closest('.modal');
    if ($modal.length && $target[0] === $modal[0]) {
      var modal = $modal.data('bs.modal');
      if (modal && modal.hasBackdrop) {
        modal.hide();
      }
    }
  })
  .on('keydown', function (e) {
    if (e.keyCode === 27) {
      var $modals = $('.modal.in');
      $modals.length && $modals.last().modal('hide');
    }
  });

function closeDropdowns() {
  $('.btn-group.open')
    .removeClass('open')
    .find('[data-toggle="dropdown"]')
    .attr('aria-expanded', 'false');
}
