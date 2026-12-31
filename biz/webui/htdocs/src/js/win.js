var $ = require('jquery');

var alertDialog;
var confirmDialog;
var handleConfirm;
var confirmQueue = [];
var confirmActive;

var DISSMISS_BTN = '<button type="button" class="btn btn-default" data-dismiss="modal">Close</button>';

exports.DISSMISS_BTN = DISSMISS_BTN;

function isFunc(fn) {
  return typeof fn === 'function';
}

function isStr(str) {
  return typeof str === 'string';
}

function wrapDialog(body, footer) {
  return '<div class="modal fade w-win-dialog" tabindex="-1" role="dialog">' +
    '<div class="modal-dialog" role="document">' +
      '<div class="modal-content">' +
        '<div class="modal-body">' + body + '</div>' +
        '<div class="modal-footer">' + footer + '</div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function createAlert() {
  if (!alertDialog) {
    var footer = DISSMISS_BTN + '<button type="button" class="btn btn-primary w-copy-text-with-tips" data-dismiss="modal"></button>';
    alertDialog = $(wrapDialog('<pre class="alert alert-danger"></pre>', footer));
  }
  return alertDialog;
}

function createConfirm() {
  if (!confirmDialog) {
    var footer = '<button type="button" class="btn btn-default w-win-cancel" data-dismiss="modal">Cancel</button>' +
        '<button type="button" class="btn btn-danger w-win-delete-all" data-dismiss="modal">Delete All</button>' +
        '<button type="button" class="btn btn-primary w-win-confirm" data-dismiss="modal">Confirm</button>';
    confirmDialog = $(wrapDialog('<pre></pre>', footer));
    confirmDialog.on('click', '.w-win-cancel', function () {
      resolveConfirm(false);
    });
    confirmDialog.on('click', '.w-win-delete-all', function () {
      resolveConfirm(2);
    });
    confirmDialog.on('click', '.w-win-confirm', function () {
      resolveConfirm(1);
    });
    confirmDialog.on('hidden.bs.modal', function (e) {
      if (e.target !== confirmDialog[0]) {
        return;
      }
      handleConfirm = null;
      confirmActive = false;
      showConfirm();
    });
  }
  return confirmDialog;
}

function resolveConfirm(result) {
  var callback = handleConfirm;
  handleConfirm = null;
  if (isFunc(callback)) {
    try {
      callback(result);
    } catch (err) {
      confirmDialog.modal('hide');
      throw err;
    }
  }
}

function mockAlert(msg, copyText, btnText, className) {
  createAlert();
  var pre = alertDialog.find('pre').text(msg)[0];
  pre.className = 'alert ' + (className || 'alert-danger');
  alertDialog.modal('show');
  var btn = alertDialog.find('.w-copy-text-with-tips');
  if (copyText && isStr(copyText)) {
    btn.text(btnText || 'Copy');
    btn.show().attr('data-clipboard-text', copyText);
  } else {
    btn.hide();
  }
}

function showConfirm() {
  if (confirmActive || !confirmQueue.length) {
    return;
  }
  var item = confirmQueue.shift();
  confirmActive = true;
  confirmDialog.find('.w-win-delete-all')[item.removeAllBtn ? 'show' : 'hide']();
  handleConfirm = item.cb;
  confirmDialog.find('pre').text(item.msg);
  if (item.flag) {
    confirmDialog.attr('data-confirm-flag', item.flag);
  } else {
    confirmDialog.removeAttr('data-confirm-flag');
  }
  confirmDialog.modal('show');
}

function mockConfirm(msg, cb, removeAllBtn, flag) {
  createConfirm();
  confirmQueue.push({ msg: msg, cb: cb, removeAllBtn: removeAllBtn, flag: flag });
  showConfirm();
}

exports.alert = mockAlert;
exports.confirm = mockConfirm;
exports.isFunc = isFunc;
exports.isStr = isStr;
