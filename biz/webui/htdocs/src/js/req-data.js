require('../css/req-data.css');
require('react-virtualized/styles.css');

var AutoSizer = require('react-virtualized/dist/commonjs/AutoSizer').default;
var List = require('react-virtualized/dist/commonjs/List').default;
var React = require('react');
var findDOMNode = require('react-dom').findDOMNode;
var $ = require('jquery');
var QRCodeDialog = require('./qrcode-dialog');
var util = require('./util');
var settings = require('./columns');
var FilterInput = require('./filter-input');
var ContextMenu = require('./context-menu');
var iframes = require('./iframes');
var dataCenter = require('./data-center');
var storage = require('./storage');
var message = require('./message');
var Icon = require('./icon');
var ModalHeader = require('./modal-header');
var BackToBottomBtn = require('./back-to-bottom-btn');
var Dialog = require('./dialog');
var ModalFooter = require('./modal-footer');
var Input = require('./input');

var trigger = util.trigger;
var addEvent = util.on;
var preventBlur = util.preventBlur;
var getHide = util.getHide;
var isCtrl = util.isCtrl;
var isShift = util.isShift;
var canAbort = util.canAbort;
var createObj = util.createObj;
var TREE_ROW_HEIGHT = 24;
var ROW_STYLE = { outline: 'none' };
var globalWin = window;
var columnState = createObj();
var columnKeys = createObj();
var CMD_RE = /^:dump\s+(\d{1,15})\s*$/;
var BODY_FILTER = /(^\s*|\s+)(content|c|b|body):/i;
var BASE_DOM = '.ReactVirtualized__Grid:first';
var MAX_LEN = 64;
var KW_TIPS = util.KW_TIPS;
var ERROR_STYLE = 'w-error-status';
var FROM_FLAG = '&from_5b6af7b9884e1165';
var EXCLUDE_TIP = 'Exclude All Matching ';
var HINTS = [
  '<' + KW_TIPS + 'URL>',
  'd:<' + KW_TIPS + 'domain>',
  'm:<' + KW_TIPS + 'HTTP method>',
  's:<' + KW_TIPS + 'HTTP status code>',
  'h:<' + KW_TIPS + 'request or response headers>',
  'b:<' + KW_TIPS + 'request or response body>'
];
var contextMenuList = [
  {
    name: 'Actions',
    list: [
      { name: 'Abort' },
      { name: 'Replay' },
      { name: 'Replay Times', action: 'replayTimes' },
      { name: 'Edit Request' },
      { name: 'Mark' },
      { name: 'Unmark' },
      { name: 'Edit Rules' },
      { name: 'Test Rules' }
    ]
  },
  {
    name: 'Show',
    list: [
      { name: 'New Tab' },
      { name: 'QR Code' },
      { name: 'Overview' },
      { name: 'Inspectors' },
      { name: 'Timeline' },
      { name: 'Preview' },
      { name: 'Source' },
      { name: 'All Cached Sessions' },
      { name: 'Tree View', action: 'toggleView' }
    ]
  },
  {
    name: 'Copy',
    shiftToEdit: true,
    list: [
      { name: 'Cell Text' },
      { name: 'URL' },
      { name: 'URL (-Query)' },
      { name: 'as cURL' },
      { name: 'Client IP' },
      { name: 'Server IP' },
      { name: 'Cookie' },
      { name: 'Raw Request' },
      { name: 'Raw Response' }
    ]
  },
  {
    name: 'Remove',
    list: [
      { name: 'All' },
      { name: 'One' },
      { name: 'Others' },
      { name: 'Selected' },
      { name: 'Unselected' },
      { name: 'Unmarked' },
      { name: 'All Matching Hosts', action: 'removeAllSuchHost' },
      { name: 'All Matching URLs', action: 'removeAllSuchURL' }
    ]
  },
  {
    name: '+Rule',
    list: [
      { name: 'Mapping' },
      { name: 'Network' },
      { name: 'Request' },
      { name: 'Response' },
      { name: 'Debug' },
      { name: 'Emudhra' },
      { name: 'iOS/MacOS (BoringSSL)' }
    ]
  },
  {
    name: 'Tree',
    list: [
      { name: 'Expand' },
      { name: 'Collapse' },
      { name: 'Expand All' },
      { name: 'Collapse All' },
      { name: 'List View', action: 'toggleView' }
    ]
  },
  {
    name: 'Settings',
    list: [
      { name: 'Edit Settings' },
      { name: EXCLUDE_TIP + 'Hosts', action: 'excludeHost' },
      { name: EXCLUDE_TIP + 'URLs', action: 'excludeUrl' }
    ]
  },
  { name: 'Save' },
  { name: 'Import' },
  { name: 'Export' },
  {
    name: 'Others',
    action: 'Plugins',
    list: []
  },
  { name: 'Help', sep: true }
];

var showRulesDialog = function(data) {
  trigger('showRulesDialog', data);
};

var getCellText = function (target) {
  return ((target.attr('data-custom') ? target.attr('title') : target.text()) || '').trim();
};

var preventInputBlur = function (e) {
  e.target.nodeName != 'INPUT' && preventBlur(e);
};

var getUrl = function (item, treeUrl, withoutQuery) {
  item = util.getUrl((item && item.url) || treeUrl);
  return item && withoutQuery ? item.replace(/[?#].*$/, '') : item;
};

var getFocusItemList = function (curItem) {
  if (!curItem || curItem.selected) {
    return;
  }
  return [curItem];
};

var collapseAll = function (node) {
  if (node.children) {
    node.expand = false;
    node.pExpand = false;
    node.children.forEach(collapseAll);
  }
};

var expandAll = function (node) {
  if (node.children) {
    node.expand = true;
    node.pExpand = true;
    node.children.forEach(expandAll);
  }
};

var Spinner = React.createClass({
  render: function () {
    var order = this.props.order;
    var desc = order == 'desc';
    if (!desc && order != 'asc') {
      order = null;
    }
    order = order ? ' spinner-' + order : '';
    return (
      <div className="w-spinner">
        <Icon name="triangle-top" className={order} />
        <Icon name="triangle-bottom" className={order} />
      </div>
    );
  }
});

function getColStyle(col, style) {
  style = style ? $.extend({}, style) : {};
  style[col.minWidth ? 'minWidth' : 'width'] = settings.getWidth(col);
  return style;
}

function getRuleStyle(data) {
  var rules = data.rules;
  if (!rules) {
    return '';
  }
  var rule = rules.rule;
  if (rule && (rule.isLoc || rule.isSpec)) {
    return ' w-has-local';
  }
  return data[dataCenter.HAS_RULES_KEY] ? ' w-has-rules' : '';
}

function getClassName(data) {
  return (
    getStatusClass(data) +
    ' w-req-data-item' +
    (data.isHttps ? ' w-tunnel' : '') +
    getRuleStyle(data) +
    (data.selected ? ' w-selected' : '') +
    (data.isPR ? ' w-pr' : '')
  );
}

function isVisible(item) {
  return !item.hide;
}

function isVisibleInTree(item) {
  var parent = item.parent;
  return !parent || (parent.expand && parent.pExpand);
}

var TYPE_MAP = {
  'JS': 'warning',
  'CSS': 'info',
  'HTML': 'success',
  'IMG': 'active',
  'JSON': '_json',
  'XML': '_xml'
};

function getStatusClass(data) {
  var headers = data.res.headers;
  var type = TYPE_MAP[util.getContentType(headers)] || '';
  var statusCode = data.res.statusCode;
  var customData = data.customData;
  if (data.reqError || data.resError || (customData && customData.error)) {
    type += ' danger ' + ERROR_STYLE;
  } else if (statusCode == 403) {
    type += ' w-forbidden';
  } else if (statusCode && (!/^\d+$/.test(statusCode) || statusCode >= 400)) {
    type += ' ' + ERROR_STYLE;
  }

  if (data.mark) {
    type += ' w-mark';
  }

  return type;
}

function getType(className) {
  if (className.indexOf(ERROR_STYLE) !== -1) {
    return 'ERROR';
  }
  if (className.indexOf('warning') !== -1) {
    return 'JS';
  }
  if (className.indexOf('info') !== -1) {
    return 'CSS';
  }
  if (className.indexOf('success') !== -1) {
    return 'HTML';
  }
  if (className.indexOf('active') !== -1) {
    return 'IMG';
  }
  if (className.indexOf('_json') !== -1) {
    return 'JSON';
  }
  if (className.indexOf('_xml') !== -1) {
    return 'XML';
  }
  return '';
}

var END_RE = /:\/(.+)\/([miud]{0,4})$/;
var cacheKeys = {};

function getValue(item, key) {
  var regex;
  var decode;
  var index = key.indexOf(':/');
  var match = index !== -1 && END_RE.exec(key);
  if (match) {
    var rawKey = key;
    var cache = cacheKeys[rawKey];
    if (cache && cache.rawKey === rawKey) {
      key = cache.key;
      regex = cache.regex;
      decode = cache.decode;
    } else {
      var pattern = match[1];
      var flags = match[2] || '';
      if (flags.indexOf('d') !== -1) {
        decode = true;
        flags = flags.split('d').join('');
      }
      try {
        regex = new RegExp(pattern, flags);
      } catch (e) {}
      key = key.substring(0, index);
      cache = {
        rawKey: rawKey,
        key: key,
        regex: regex,
        decode: decode
      };
      cacheKeys[rawKey] = cache;
    }
  }
  var value;
  if (key === 'req.body') {
    value = util.isText(item.req.headers) ? util.getBody(item.req, true) : '';
  } else if (key === 'res.body') {
    value = util.isText(item.res.headers) ? util.getBody(item.res) : '';
  } else {
    value = util.getValue(item, key);
  }
  if (!value || !match) {
    return value;
  }
  if (!regex || !regex.test(value)) {
    return '';
  }
  value = RegExp.$1;
  if (value && decode) {
    try {
      value = decodeURIComponent(value);
    } catch (e) {}
  }
  return value;
}

function getIcon(data, className) {
  var name;
  if (className.indexOf('danger') !== -1) {
    name = 'remove-circle';
  } else if (className.indexOf('w-forbidden') !== -1) {
    name = 'ban-circle';
  } else if (data && !data.endTime && !data.lost) {
    name = 'hourglass';
  }
  if (name) {
    return <Icon name={name} className="icon-leaf" />;
  }
  var type = getType(className);
  var status = data.res && data.res.statusCode;
  if (type !== 'ERROR' && status != 101) {
    status = null;
  }
  return status || type ? <span className="w-type-icon">{status || type }</span> : <Icon name="file" />;
}

function removeHighlight(elem) {
  elem.removeClass('highlight');
}

function getRuleFileName(rule) {
  rule = rule && rule.file;
  return rule && /^File: /.test(rule) ? rule.substring(6) : null;
}

function getRulesFile(item) {
  var rules = item && item.rules;
  if (!rules) {
    return;
  }
  var keys = Object.keys(rules);
  for (var i = 0, len = keys.length; i < len; i++) {
    var rule = rules[keys[i]];
    var list = rule.list;
    var fileName = getRuleFileName(rule);
    if (fileName || !list) {
      return fileName;
    }
    for (var j = 0, jLen = list.length; j < jLen; j++) {
      if (fileName = getRuleFileName(list[j])) {
        return fileName;
      }
    }
  }
}

var Row = React.createClass({
  render: function () {
    var p = this.props;
    var order = p.order;
    var notQuery = p.notQuery;
    var draggable = p.draggable;
    var columnList = p.columnList;
    var item = p.item;
    var style = item.style;
    var isImport = item.importedData;

    return (
      <table className="table w-req-table" key={p.key} style={p.style} data-id={item.id}>
        <tbody className="w-hover-body">
          <tr
            tabIndex="-1"
            draggable={draggable}
            data-id={item.id}
            className={getClassName(item) + (item.highlight ? ' w-highlight' : '')}
            style={ROW_STYLE}
          >
            <th className="order" scope="row" style={style}>
              {order}
              {isImport ? <Icon name="import" /> : null}
              {item.fc && !isImport ? <Icon name={item.testId ? 'text-size' : 'send'} /> : null}
            </th>
            {columnList.map(function (col) {
              var name = col.name;
              var value;
              var url;
              var isCustom;
              if (name === 'custom1') {
                var key1 = dataCenter.custom1Key;
                if (util.notEStr(key1)) {
                  isCustom = true;
                  item.custom1 = getValue(item, key1);
                }
              } else if (name === 'custom2') {
                var key2 = dataCenter.custom2Key;
                if (util.notEStr(key2)) {
                  isCustom = true;
                  item.custom2 = getValue(item, key2);
                }
              } else if (name === 'path') {
                value = item.shortPath;
                url = item.url;
              }
              value = value || util.getCellValue(item, col);
              if (value && notQuery && name === 'path') {
                var index = value.indexOf('?');
                if (index !== -1) {
                  value = value.substring(0, index);
                }
              }
              var colStyle = getColStyle(col, style);
              var icon = col.iconKey && util.getProperty(item, col.iconKey);

              return (
                <td
                  key={name}
                  className={col.className}
                  style={colStyle}
                  data-custom={isCustom ? 1 : null}
                  title={col.showTitle ? (url || value) : null}
                >
                  {util.isFunc(col.getIcon) ? col.getIcon(item) : null}
                  {icon && util.isStr(icon) ? <img className="w-cell-img" src={icon} /> : null}
                  {isCustom && value && value.length > 1690 ? value.substring(0, 1680) + '...' : value}
                </td>
              );
            })}
          </tr>
        </tbody>
      </table>
    );
  }
});

var ReqData = React.createClass({
  getInitialState: function () {
    var dragger = settings.getDragger();
    dragger.onDrop = dragger.onDrop.bind(this);
    return {
      draggable: true,
      columns: settings.getSelectedColumns(),
      dragger: dragger,
      sessionsName: ''
    };
  },
  componentDidUpdate: function () {
    var self = this;
    self.isShownBtn && trigger('checkAtBottom');
    if (storage.get('disabledHNR') === '1') {
      return;
    }
    var modal = self.props.modal;
    if (!modal.isTreeView || !self.visibleList || self.startIndex == null) {
      return;
    }
    var curNewIdList = dataCenter.curNewIdList;
    if (!curNewIdList || !curNewIdList.length) {
      return;
    }
    dataCenter.curNewIdList = null;
    var leafMap = {};
    var visibleMap = {};
    var list = self.visibleList;
    var lightList = [];
    var visibleLeafMap = {};
    var item;
    for (var i = self.startIndex; i <= self.endIndex; i++) {
      item = list[i];
      if (item) {
        var itemData = item.data;
        if (!item.parent) {
          $.extend(leafMap, item.map);
          visibleMap[item.path] = 1;
        } else if (!itemData) {
          visibleMap[item.path] = 1;
        } else if (isVisibleInTree(item)) {
          visibleLeafMap[itemData.id] = 1;
          if (curNewIdList.indexOf(itemData.id) !== -1) {
            lightList.push(item);
          }
        }
      }
    }
    var overflow = dataCenter.overflowCount();
    if (overflow > 0) {
      var hasChanged;
      var allList = modal.list;
      var len = allList.length;
      for (i = 0; i < len; i++) {
        item = allList[i];
        if (
          item.hide ||
          (!item.active && !visibleLeafMap[item.id] && !leafMap[item.id])
        ) {
          allList.splice(i, 1);
          --overflow;
          --i;
          --len;
          hasChanged = true;
          if (overflow <= 0) {
            break;
          }
        }
      }
      if (overflow > 0) {
        len = allList.length;
        for (i = 0; i < len; i++) {
          item = allList[i];
          if (!item.active && !visibleLeafMap[item.id]) {
            allList.splice(i, 1);
            --overflow;
            --i;
            --len;
            hasChanged = true;
            if (overflow <= 0) {
              break;
            }
          }
        }
      }
      if (hasChanged) {
        modal.updateTree();
        trigger('updateGlobal');
      }
    }
    curNewIdList.forEach(function (id) {
      var newItem = leafMap[id];
      if (newItem) {
        var parent = newItem.parent;
        while (parent) {
          if (visibleMap[parent.path]) {
            visibleMap[parent.path] = 0;
            lightList.push(parent);
          }
          if (lightList.indexOf(newItem) === -1 && isVisibleInTree(newItem)) {
            lightList.push(newItem);
          }
          parent = parent.parent;
        }
      }
    });
    var overCount = Math.floor((lightList.length - 60) / 2);
    if (overCount > 0) {
      lightList = lightList.slice(overCount, -overCount);
    }
    lightList = lightList
      .map(function (item) {
        var elem = $('tr' + (item.data ? '[data-id="' + item.data.id : '[data-tree="' + item.path) + '"]:not(.highlight)');
        if (elem.length) {
          return elem.addClass('highlight');
        }
      })
      .filter(util.noop);
    if (lightList.length) {
      setTimeout(function () {
        lightList.forEach(removeHighlight);
      }, 800);
    }
  },
  getActivedList: function (item) {
    return getFocusItemList(item) || this.props.modal.getSelectedList();
  },
  componentDidMount: function () {
    var self = this;
    var timer;
    var update = function () {
      self.setState({});
    };
    addEvent('hashFilterChange onColumnTitleChange', update);
    addEvent('onColumnsChanged', function () {
      self.setState({ columns: settings.getSelectedColumns() });
    });
    addEvent('changeRecordState', function (_, type) {
      self.setState({ record: type }, self.updateList);
    });
    addEvent('selectedIndex', function (_, index) {
      var list = self.props.modal.getList();
      var item = list && (list[index] || list[list.length - 1]);
      item && self.triggerActiveItem(item);
    });
    addEvent('focusNetworkFilterInput', function() {
      self.refs.filterInput.focus();
    });
    addEvent('saveSessions', function (_, item) {
      var list = util.isArr(item) && item.length ? item : self.getActivedList(item);
      var len = list && list.length;
      if (!len) {
        return;
      }
      self._sessionsList = list;
      self._pendingSave = false;
      self.refs.saveSessions.show();
      setTimeout(function () {
        util.focus(self.refs.sessionsName);
      }, 500);
    });
    addEvent('replayTreeView', function (_, dataId, count) {
      var item = self.props.modal.getTreeNode(dataId);
      var parent = item && item.parent;
      if (!parent) {
        return;
      }
      var list = parent.children.filter(isVisibleInTree);
      item = list[list.length - 1];
      item && self.scrollToRow(item, count);
    });
    var render = function () {
      clearTimeout(timer);
      timer = setTimeout(update, 60);
    };
    self.container = $(self.refs.container);
    self.content = findDOMNode(self.refs.content);
    var clickedCount = 0;
    self.$content = $(self.content)
      .on('dblclick', 'tr', function () {
        if (clickedCount > 2) {
          trigger('toggleDetailTab');
        }
      })
      .on('click', 'tr', function (e) {
        var id = this.getAttribute('data-id');
        if (id) {
          if (dataCenter.lastSelectedDataId != id) {
            clickedCount = 0;
            dataCenter.lastSelectedDataId = id;
          }
          ++clickedCount;
          var item = self.props.modal.getItem(id);
          self.onClick(e, item);
        }
      });
    var toggleDraggable = function (e) {
      var draggable = !e.shiftKey;
      if (self.state.draggable === draggable) {
        return;
      }
      self.setState({ draggable: draggable });
    };
    self.container
      .on('keydown', function (e) {
        var modal = self.props.modal;
        toggleDraggable(e);
        var item;
        if (e.keyCode == 38) {
          //up
          if (isCtrl(e)) {
            item = modal.start();
          } else {
            item = modal.prev();
          }
        } else if (e.keyCode == 40) {
          //down
          if (isCtrl(e)) {
            item = modal.end();
          } else {
            item = modal.next();
          }
        }

        if (item) {
          self.onClick(e, item, true);
          preventBlur(e);
        }
      })
      .on('scroll', render)
      .on('keyup', toggleDraggable)
      .on('mouseover', toggleDraggable)
      .on('mouseleave', toggleDraggable);

    $(globalWin).on('resize', render);
    addEvent('ensureSelectedItemVisible', function () {
      var modal = self.props.modal;
      var selected = modal.getSelectedList()[0];
      if (selected && modal.isTreeView) {
        selected = modal.getTreeNode(selected.id);
      }
      if (selected) {
        self.scrollToRow(selected);
      }
    });
    addEvent('focusNetworkList', function () {
      self.container.focus();
    });
    var curRemoteUrl;
    var importRemoteUrl = function () {
      var hash = location.hash.substring(1);
      var index = hash.indexOf('?');
      if (index === -1) {
        return;
      }
      var sessionsUrl = util.parseQuery(
        hash.substring(index + 1),
        null,
        null,
        decodeURIComponent
      ).sessionsUrl;
      if (
        !/^https?:\/\/[^/]/i.test(sessionsUrl) ||
        sessionsUrl === curRemoteUrl
      ) {
        return;
      }
      curRemoteUrl = sessionsUrl.replace(/#.*$/, '');
      var url = curRemoteUrl;
      if (curRemoteUrl.indexOf(FROM_FLAG) === -1) {
        url += (url.indexOf('?') === -1 ? '?' : '') + FROM_FLAG;
      }
      trigger('importSessionsFromUrl', url);
    };
    importRemoteUrl();
    $(globalWin).on('hashchange', importRemoteUrl);
    var hideBackBtn = function() {
      if (self.isShownBtn) {
        self.isShownBtn = false;
        self.refs.backBtn.hide();
      }
    };
    self.hideBackBtn = hideBackBtn;
    self.isShownBtn = false;
    addEvent('toggleBackToBottomBtn', function(_, show) {
      if (show) {
        if (!self.isShownBtn) {
          self.isShownBtn = true;
          self.refs.backBtn.show();
        }
      } else {
        hideBackBtn();
      }
    });
    addEvent('checkViewInspectors', function(_, reqId) {
      self._curComposerReqId = reqId && { reqId: reqId };
      reqId && self.props.modal.getItem(reqId) && self.showViewInspectorsBtn(true);
    });
    addEvent('setActiveSession', function(_, reqId) {
      var item = self.props.modal.getItem(reqId);
      item && self.triggerActiveItem(item);
    });
  },
  onDragStart: function (e) {
    var target = $(e.target).closest('.w-req-data-item');
    var dataId = target.attr('data-id');
    if (dataId) {
      e.dataTransfer.setData('reqDataId', dataId);
    }
  },
  getSelectedRows: function (item) {
    var active = this.props.modal.getActive();
    if (!active || item === active) {
      return;
    }
    return [active, item];
  },
  onClick: function (e, item, hm) {
    if (!item) {
      return;
    }
    var self = this;
    var modal = self.props.modal;
    var rows;
    var allowMultiSelect = isCtrl(e);
    var removeSelected = function() {
      self.$content.find('tr.w-selected').removeClass('w-selected');
    };
    if (hm) {
      self.clearSelection();
      removeSelected();
      item.selected = true;
      self.setSelected(item);
    } else if (e.shiftKey && (rows = self.getSelectedRows(item))) {
      removeSelected();
      modal.setSelectedList(rows[0], rows[1], self.setSelected);
    } else {
      if (!allowMultiSelect) {
        removeSelected();
        self.clearSelection();
      }
      item.selected = !allowMultiSelect || !item.selected;
      self.setSelected(item, true);
    }

    modal.clearActive();
    item.active = item.selected;
    hm && self.scrollToRow(item);
    trigger('networkStateChange');
    trigger('selectedSessionChange', item);
  },
  setSelected: function (item, unselect) {
    if (item.selected) {
      this.$content.find('tr[data-id=' + item.id + ']').addClass('w-selected');
    } else if (unselect) {
      this.$content
        .find('tr[data-id=' + item.id + ']')
        .removeClass('w-selected');
    }
  },
  clearSelection: function () {
    this.props.modal.clearSelection();
  },
  getFilterList: function () {
    var settings = dataCenter.getFilterText();
    if (settings.disabledExcludeText) {
      return [];
    }
    return settings.excludeText.trim().split(/\s+/);
  },
  updateFilter: function (str) {
    var settings = dataCenter.getFilterText();
    settings.excludeText = str;
    settings.disabledExcludeText = false;
    dataCenter.setFilterText(settings);
    trigger('filterChanged');
  },
  getActiveList: function (curItem) {
    if (!curItem.selected) {
      return [curItem];
    }
    return this.props.modal.getSelectedList();
  },
  removeAllSuchHost: function (item, justRemove) {
    var hostList = [];
    var self = this;
    var list = self.getActiveList(item);
    list.forEach(function (item) {
      var host = item.isHttps ? item.path : item.hostname;
      if (hostList.indexOf(host) === -1) {
        hostList.push(host);
      }
    });
    self.props.modal.removeByHostList(hostList);
    if (!justRemove) {
      var filterList = self.getFilterList();
      hostList.forEach(function (host) {
        host = 'H:' + host;
        if (filterList.indexOf(host) === -1) {
          filterList.unshift(host);
        }
      });
      self.updateFilter(filterList.join('\n'));
      trigger('shakeSettings');
    }
    trigger('updateGlobal');
  },
  removeTreeNode: function (treeId, others) {
    if (this.props.modal.removeTreeNode(treeId, others)) {
      trigger('updateGlobal');
    }
  },
  removeAllSuchURL: function (item, justRemove) {
    var urlList = [];
    var self = this;
    var list = self.getActiveList(item);
    list.forEach(function (item) {
      var url = item.isHttps
        ? item.path
        : item.url.replace(/\?.*$/, '').substring(0, 1024);
      if (urlList.indexOf(url) === -1) {
        urlList.push(url);
      }
    });
    self.props.modal.removeByUrlList(urlList);
    if (!justRemove) {
      var filterList = self.getFilterList();
      urlList.forEach(function (url) {
        if (filterList.indexOf(url) === -1) {
          filterList.unshift(url);
        }
      });
      self.updateFilter(filterList.join('\n'));
      trigger('shakeSettings');
    }
    trigger('updateGlobal');
  },
  triggerActiveItem: function (item) {
    this.onClick('', item, true);
    trigger('networkStateChange');
  },
  onClickHeadMenu: function(action) {
    var col = this.curHeadCol;
    if (col) {
      settings.setWidth(col.name, action);
      this.setState({columns: settings.getSelectedColumns()});
    }
  },
  onClickContextMenu: function (action, e, parentAction, name) {
    var self = this;
    var item = self.currentFocusItem;
    var modal = self.props.modal;
    var treeId = self.treeTarget;
    var curUrl = (item && item.url) || (treeId && treeId + '/');
    var getSessions = function () {
      if (treeId && !self.isTreeLeafNode) {
        return [modal.getListByPath(treeId) || item];
      }
      return [item];
    };
    self.currentFocusItem = null;
    var isEmudhra;
    switch (parentAction || action) {
    case 'New Tab':
      curUrl && globalWin.open(curUrl);
      break;
    case 'QR Code':
      self.refs.qrcodeDialog.show(curUrl);
      break;
    case 'Preview':
      util.openPreview(item);
      break;
    case 'Source':
      util.openEditor(util.stringify(item));
      break;
    case 'All Cached Sessions':
      self.dumpSessions(10000000);
      break;
    case 'toggleView':
      trigger('switchTreeView');
      break;
    case 'Overview':
      self.triggerActiveItem(item);
      trigger('showOverview');
      break;
    case 'Inspectors':
      self.triggerActiveItem(item);
      trigger('showInspectors');
      break;
    case 'Timeline':
      self.triggerActiveItem(item);
      trigger('showTimeline');
      break;
    case 'Composer':
    case 'Edit Request':
      trigger('composer', item);
      break;
    case 'Mark':
    case 'Unmark':
      var list = this.getActivedList(item);
      if (list) {
        var isMark = action === 'Mark';
        list.forEach(function (item) {
          item.mark = isMark;
        });
      }
      this.setState({});
      break;
    case 'Replay':
      trigger('replaySessions', [item, isShift(e)]);
      break;
    case 'replayTimes':
      trigger('replaySessions', [item, true]);
      break;
    case 'Export':
      trigger('exportSessions', getSessions());
      break;
    case 'Edit Rules':
      showRulesDialog({filename: getRulesFile(item)});
      break;
    case 'Test Rules':
      trigger('showTestRuleDialog', {session: item, treeNode: treeId && modal.getTreeNode(treeId)});
      break;
    case 'Save':
      trigger('saveSessions', getSessions());
      break;
    case 'Abort':
      trigger('abortRequest', item);
      break;
    case 'Import':
      trigger('showImportDialog');
      break;
    case 'Edit Settings':
      trigger('filterSessions', e);
      break;
    case 'removeAllSuchHost':
      curUrl && self.removeAllSuchHost(item, true);
      break;
    case 'removeAllSuchURL':
      curUrl && self.removeAllSuchURL(item || curUrl, true);
      break;
    case 'excludeHost':
      curUrl && self.removeAllSuchHost(item);
      break;
    case 'excludeUrl':
      curUrl && self.removeAllSuchURL(item || curUrl);
      break;
    case 'One':
      if (treeId) {
        self.removeTreeNode(treeId);
      } else {
        trigger('removeIt', item);
      }
      break;
    case 'All':
      trigger('clearAll');
      break;
    case 'Others':
      if (treeId) {
        self.removeTreeNode(treeId, true);
      } else {
        trigger('removeOthers', item);
      }
      break;
    case 'Selected':
      trigger('removeSelected');
      break;
    case 'Unselected':
      trigger('removeUnselected');
      break;
    case 'Unmarked':
      trigger('removeUnmarked');
      break;
    case 'Help':
      trigger('openUrl', util.getDocUrl('gui/network.html'));
      break;
    case 'Plugins':
      iframes.fork(action, {
        port: dataCenter.getPort(),
        type: 'network',
        name: name,
        activeItem: item,
        activeList: modal.getListByPath(treeId),
        selectedList: modal.getSelectedList()
      });
      break;
    case 'Expand':
    case 'Collapse':
      self.toggleNode(treeId);
      break;
    case 'Expand All':
      self.expandAll(treeId);
      break;
    case 'Collapse All':
      self.collapseAll(treeId);
      break;
    case 'Network':
    case 'Mapping':
    case 'Request':
    case 'Response':
    case 'Debug':
      trigger('showAddRulesDialog', {session: item, treeNode: treeId && modal.getTreeNode(treeId), type: action});
      break;
    case 'Emudhra':
      isEmudhra = true;
    case 'iOS/MacOS (BoringSSL)': // eslint-disable-line no-fallthrough
      showRulesDialog({ rules: '* enable://' + (isEmudhra ? 'emudhra' : 'boringssl') + ' includeFilter://clientIp:' + item.req.ip });
      break;
    }
  },
  onHeadCtxMenu: function(e) {
    preventBlur(e);
    var name = $(e.target).closest('th').attr('data-name');
    var col = settings.getColumn(name);
    var menus = col && col.menus;
    if (!menus) {
      return;
    }
    this.curHeadCol = col;
    var data = util.getMenuPosition(e, 130, 310);
    data.list = menus;
    data.radio = true;
    data.className = 'w-ctx-radio-list';
    this.refs.headContextMenu.show(data);
  },
  onContextMenu: function (e) {
    var target = $(e.target);
    var nodeName =  target.prop('nodeName');
    var el = target.closest('.w-req-data-item');
    preventBlur(e);
    if (!el.length) {
      el = target.closest('.w-req-table');
    }
    var self = this;
    var modal = self.props.modal;
    var dataId = el.attr('data-id');
    var isTreeView = modal.isTreeView;
    clearTimeout(self._delayCtxTimer);
    if (!isTreeView && !dataId) {
      var con = self.container.find(BASE_DOM);
      if (con.length && document.elementFromPoint && con[0].offsetHeight < con[0].scrollHeight) {
        var pageX = e.pageX;
        var pageY = e.pageY;
        self._delayCtxTimer = setTimeout(function () {
          target = $(document.elementFromPoint(pageX, pageY)).closest('.w-req-data-item')[0];
          target && self.onContextMenu({
            target: target,
            pageX: pageX,
            pageY: pageY,
            preventDefault: util.noop
          });
        }, 300);
        return;
      }
    }
    var treeId = el.attr('data-tree');
    var item = modal.getItem(dataId);
    var disabled = !item;
    var cellText = item && (nodeName === 'TD' || nodeName === 'TH') && getCellText(target);
    var treeNodeData = isTreeView && modal.getTreeNode(treeId);
    self.treeTarget = null;
    self.currentFocusItem = item;
    var clickBlank = disabled && !treeNodeData;
    var list1 = contextMenuList[1].list;
    if (disabled || clickBlank) {
      list1[5].disabled = true;
    } else {
      var type = util.getContentType(item.res.headers);
      list1[5].disabled =
        !item.res.base64 || (type !== 'HTML' && type !== 'IMG');
    }
    list1[0].disabled = clickBlank;
    list1[1].disabled = clickBlank;
    list1[2].disabled = disabled;
    list1[3].disabled = disabled;
    list1[4].disabled = disabled;
    list1[6].disabled = disabled;
    list1[8].icon = isTreeView ? 'globe' : 'tree-conifer';
    list1[8].name = isTreeView ? 'List View' : 'Tree View';
    contextMenuList[2].disabled = disabled && !treeId;
    var treeUrl = treeId ? treeId + '/' : '';
    var isTreeNode = disabled && !treeUrl;
    contextMenuList[2].list.forEach(function (menu) {
      menu.disabled = disabled;
      switch (menu.name) {
      case 'Cell Text':
        menu.hide = isTreeView;
        menu.copyText = cellText;
        menu.disabled = disabled || !cellText;
        break;
      case 'URL (-Query)':
        menu.copyText = getUrl(item, treeUrl, true);
        menu.disabled = isTreeNode;
        break;
      case 'URL':
        menu.copyText = getUrl(item, treeUrl);
        menu.disabled = isTreeNode;
        break;
      case 'as cURL':
        menu.copyText = util.asCURL(item);
        break;
      case 'Client IP':
        menu.copyText = item && item.clientIp;
        break;
      case 'Server IP':
        var serverIp = item && util.getServerIp(item);
        menu.disabled = !serverIp;
        menu.copyText = serverIp;
        break;
      case 'Cookie':
        var cookie = item && item.req.headers.cookie;
        menu.disabled = !cookie;
        menu.copyText = cookie;
        break;
      case 'Raw Request':
        var rawRequest = util.getRawReq(item);
        menu.disabled = !rawRequest;
        menu.copyText = rawRequest;
        break;
      case 'Raw Response':
        var rawResponse = util.getRawRes(item);
        menu.disabled = !rawResponse;
        menu.copyText = rawResponse;
        break;
      }
    });

    var list2 = contextMenuList[3].list;
    contextMenuList[3].disabled = disabled;
    for (var i = 0; i < 4; i++) {
      list2[i].disabled = disabled;
    }
    if (!disabled) {
      list2[0].disabled = !item.requestTime || !item.req.base64;
      list2[1].disabled = !item.endTime || !item.res.base64;
      list2[2].disabled = !item.requestTime;
      list2[3].disabled = !item.endTime;
    }

    var selectedList = modal.getSelectedList();
    var selectedCount = selectedList.length;
    var hasData = modal.list.length;
    var removeItem = contextMenuList[3].list;
    contextMenuList[3].disabled = !hasData;
    removeItem[0].disabled = !hasData;
    removeItem[1].disabled = clickBlank;
    removeItem[2].disabled = disabled || selectedCount === hasData;
    removeItem[3].disabled = !selectedCount;
    removeItem[4].disabled = selectedCount === hasData;
    removeItem[5].disabled = !modal.hasUnmarked();
    removeItem[6].disabled = clickBlank;
    removeItem[7].disabled = clickBlank;

    var filterItem = contextMenuList[6].list;
    filterItem[1].disabled = clickBlank;
    filterItem[2].disabled = clickBlank;

    var actionItem = contextMenuList[0].list;
    if (item) {
      actionItem[3].disabled = false;
      if (item.selected) {
        actionItem[4].disabled = true;
        actionItem[5].disabled = true;
        selectedList.forEach(function (selectedItem) {
          if (selectedItem.mark) {
            actionItem[5].disabled = false;
          } else {
            actionItem[4].disabled = false;
          }
        });
      } else {
        var unmark = !item.mark;
        actionItem[4].disabled = !unmark;
        actionItem[5].disabled = unmark;
      }
      if (item.selected) {
        var len = selectedList.length;
        actionItem[0].disabled = !selectedList.filter(canAbort).length;
        actionItem[1].disabled = !len;
        actionItem[2].disabled = !len || len > 1;
      } else {
        actionItem[0].disabled = !canAbort(item);
        actionItem[1].disabled = false;
        actionItem[2].disabled = false;
      }
    } else {
      for (var j = 0; j < 5; j++) {
        actionItem[j].disabled = true;
      }
    }

    var treeItem = contextMenuList[5];
    var treeList = treeItem.list;
    treeItem.hide = !isTreeView;
    treeItem.disabled = !treeNodeData && !hasData;
    if (treeNodeData) {
      var isLeaf = treeNodeData.data;
      var expand = treeNodeData.expand;

      self.treeTarget = treeId;
      self.isTreeLeafNode = isLeaf;
      treeList[0].disabled = expand || isLeaf;
      treeList[1].disabled = !expand || isLeaf;
      treeList[2].disabled = treeList[3].disabled = isLeaf;
      var count = (treeNodeData.parent || modal.root).children.length;
      removeItem[2].disabled = count <= 1;
    } else if (isTreeView) {
      treeList[0].disabled = treeList[1].disabled = true;
      treeList[2].disabled = treeList[3].disabled = !hasData;
    }
    var rulesItem = contextMenuList[4];
    var pluginItem = contextMenuList[10];
    rulesItem.hide = dataCenter.hideRulesEditor;
    rulesItem.list[5].disabled = disabled;
    rulesItem.list[6].disabled = disabled;
    contextMenuList[9].disabled = contextMenuList[7].disabled = clickBlank && !selectedCount;
    util.addPluginMenus(
      pluginItem,
      dataCenter.getNetworkMenus(),
      (treeItem.hide ? 9 : 10) - (rulesItem.hide ? 1 : 0),
      disabled,
      treeId,
      item && item.url
    );
    var height = (treeItem.hide ? 340 : 370) - (pluginItem.hide ? 30 : 0) - (rulesItem.hide ? 30 : 0);
    pluginItem.maxHeight = height;
    var data = util.getMenuPosition(e, 110, height);
    data.list = contextMenuList;
    data.className = data.marginRight < 360 ? 'w-ctx-left' : '';
    self.refs.contextMenu.show(data);
  },
  updateList: function () {
    this.refs.content.refs.list.forceUpdateGrid();
    trigger('checkAtBottom');
  },
  onFilterChange: function (keyword) {
    var self = this;
    var modal = self.props.modal;
    var filterBody = BODY_FILTER.test(keyword);
    clearTimeout(self.filterTImer);
    !filterBody && modal.search(keyword);
    self.filterTImer = setTimeout(function () {
      filterBody && modal.search(keyword);
      self.setState({ filterText: keyword }, self.updateList);
      trigger('networkStateChange');
    }, 600);
  },
  onFilterTypeChange: function (type) {
    var self = this;
    var baseDom = self.container;
    var atBottom;
    if (baseDom) {
      baseDom = baseDom.find(BASE_DOM);
      var body = baseDom.find('.ReactVirtualized__Grid__innerScrollContainer')[0];
      if (body) {
        var height = baseDom[0].offsetHeight + 5;
        var ctnHeight = body.offsetHeight;
        atBottom = ctnHeight <= height || baseDom[0].scrollTop + height >= ctnHeight;
      } else {
        atBottom = true;
      }
    }
    self.props.modal.setFilterType(type);
    self.setState({ filterType: type }, function() {
      self.updateList();
      if (atBottom) {
        self.autoRefresh();
        self._scrollTimer = setTimeout(self.autoRefresh, 30);
      } else {
        clearTimeout(self._scrollTimer);
      }
    });
  },
  dumpSessions: function(count) {
    dataCenter.setDumpCount(count);
    this.props.modal.clear();
    this.refs.filterInput.clearFilterText();
  },
  onFilterKeyDown: function (e) {
    if (e.keyCode !== 13 || !CMD_RE.test(e.target.value)) {
      return;
    }
    this.dumpSessions(parseInt(RegExp.$1, 10));
  },
  autoRefresh: function () {
    this.container.find(BASE_DOM)[0].scrollTop = 100000000;
    this.hideBackBtn();
  },
  orderBy: function (e) {
    var target = $(e.target).closest('th')[0];
    if (!target) {
      return;
    }
    var name = target.className;
    var order;
    if (name == 'order') {
      columnState = createObj();
      columnKeys = createObj();
    } else {
      order = columnState[name];
      columnKeys[name] = util.attr(target, 'data-key');
      if (order == 'desc') {
        columnState[name] = 'asc';
      } else if (order == 'asc') {
        columnState[name] = null;
      } else {
        columnState[name] = 'desc';
      }
    }

    var sortColumns = [];
    util.toKeys(columnState).forEach(function (name) {
      if ((order = columnState[name])) {
        sortColumns.push({
          name: name,
          order: order,
          key: columnKeys[name]
        });
      }
    });
    this.props.modal.setSortColumns(sortColumns);
    this.setState({});
  },
  onColumnsResort: function () {
    this.setState({ columns: settings.getSelectedColumns() });
  },
  onReplay: function (e) {
    if (!isCtrl(e)) {
      return;
    }
    if (e.keyCode === 13) {
      var useTimes = e.shiftKey;
      if (!util.hasShortcut('replaySelectedRequests' + (useTimes ? 'Times' : ''))) {
        return;
      }
      trigger('replaySessions', [null, useTimes]);
    } else if (e.keyCode === 65) {
      if (!util.hasShortcut('abortRequest')) {
        return;
      }
      preventBlur(e);
      trigger('abortRequest');
    }
  },
  renderColumn: function (col) {
    var name = col.name;
    var style = getColStyle(col);
    if (columnState[name]) {
      style.color = 'var(--c-link)';
    }
    var title;
    if (name === 'custom1' || name === 'custom2') {
      title = dataCenter[name];
    } else {
      title = col.title;
    }
    return (
      <th
        {...this.state.dragger}
        data-name={name}
        draggable={true}
        key={name}
        data-key={col.key}
        className={col.className}
        style={style}
      >
        {title}
        <Spinner order={columnState[name]} />
      </th>
    );
  },
  scrollToRow: function (target, count) {
    if (target && (target.id || (target.data && target.data.id))) {
      var index = this.getVisibleList().indexOf(target);
      if (index === -1) {
        return;
      }
      target = index + (count > 0 ? count : 0);
    }
    try {
      this.refs.content.refs.list.scrollToRow(target);
    } catch (e) {}
    this.container.focus();
  },
  getTreeNode: function (e) {
    var modal = this.props.modal;
    if (util.isStr(e)) {
      return modal.getTreeNode(e);
    }
    var elem = $(e.target).closest('.w-req-data-item');
    return modal.getTreeNode(elem.attr('data-tree'));
  },
  toggleNode: function (e) {
    var node = this.getTreeNode(e);
    if (node) {
      if (node.expand) {
        util.collapse(node);
      } else {
        util.expand(node);
      }
      this.setState({});
    }
  },
  expandAll: function (e) {
    var self = this;
    if (!e) {
      var root = self.props.modal.getTree();
      root.children.forEach(expandAll);
      return self.setState({});
    }
    var node = self.getTreeNode(e);
    if (node) {
      expandAll(node);
      self.setState({});
    }
  },
  collapseAll: function (e) {
    var self = this;
    if (!e) {
      var root = self.props.modal.getTree();
      root.children.forEach(collapseAll);
      return self.setState({});
    }
    var node = self.getTreeNode(e);
    if (node) {
      collapseAll(node);
      self.setState({});
    }
  },
  saveSessions: function (e) {
    var self = this;
    if (self._pendingSave || util.checkSubmit(e)) {
      return;
    }
    var list = self._sessionsList;
    self._pendingSave = true;
    dataCenter.saveSessions(util.strfy({
      filename: self.state.sessionsName.trim(),
      sessions: list
    }), function (data, xhr) {
      self._pendingSave = false;
      if (!data) {
        return util.showSysErr(xhr);
      }
      if (data.em) {
        return message.error(data.em);
      }
      self.refs.saveSessions.hide();
      self._sessionsList = null;
      self.setState({ sessionsName: '' });
      trigger('shakeSavedTab');
      trigger('savedSessionsChanged');
      message.success('Sessions saved successfully');
    });
  },
  renderTreeNode: function (item, options) {
    var draggable = this.state.draggable;
    var style = options.style;
    var leaf = item.data;
    var className = leaf ? getClassName(leaf) : '';
    var value = item.value;
    style.marginLeft = item.depth * 32;
    return (
      <tr
        key={leaf ? leaf.id : item.path}
        style={style}
        className={'w-req-data-item tree-node' + (leaf ? ' tree-leaf' : '') + (className ? ' ' + className : '')}
        data-id={leaf && leaf.id}
        data-tree={item.path}
        draggable={leaf && draggable}
        onClick={leaf ? null : this.toggleNode}
        title={leaf ? util.getUrl(leaf.url) : value}
        onKeyDown={function () {}}
      >
        {leaf ? (
          getIcon(leaf, className)
        ) : <Icon name={'triangle-' + (item.expand ? 'bottom' : 'right')} className="icon-fold" />}
        {value.length > 320 ? value.substring(0, 320) + '...' : value}
      </tr>
    );
  },
  enableRecord: function () {
    trigger('enableRecord');
  },
  getVisibleList: function () {
    var modal = this.props.modal;
    return modal.isTreeView
      ? modal.getTree().list.filter(isVisibleInTree)
      : modal.getList().filter(isVisible);
  },
  filterSessionsName: function (e) {
    this.setState({ sessionsName: util.formatFilename(e.target.value) });
  },
  showViewInspectorsBtn: function(visible) {
    var composerReqId = this._curComposerReqId;
    if (composerReqId && composerReqId.visible !== visible) {
      trigger('showViewInspectorsBtn', visible);
      composerReqId.visible = visible;
    }
  },
  render: function () {
    var self = this;
    var state = self.state;
    var modal = self.props.modal;
    var isTreeView = modal.isTreeView;
    var list = self.getVisibleList();
    var hasKeyword = modal.hasKeyword();
    var draggable = state.draggable;
    var columnList = state.columns.list;
    var colStyle = state.columns.style;
    var filterText = (state.filterText || '').trim();
    var record = state.record;
    var notQuery = storage.get('urlType') === '-';
    var composerReqId = self._curComposerReqId;
    var hasSort = false;
    util.toKeys(columnState).some(function (name) {
      if (columnState[name]) {
        hasSort = true;
        return true;
      }
    });
    var len = list.length;
    var hasChanged = !len;
    self.startIndex = null;
    self.endIndex = null;
    self.visibleList = list;
    hasChanged && self.showViewInspectorsBtn(false);

    return (
      <div className={'fill w-req-data-con v-box' + getHide(self.props.hide)}>
        <div
          className="w-req-data-ctn fill v-box"
          style={colStyle}
        >
          {record ? (
            <div className="w-record-status">
              {record === 'stop' ? 'Recording stopped' : 'Recording paused'}
              <button className="btn btn-primary" onClick={self.enableRecord}>
                Enable
              </button>
            </div>
          ) : null}
          <div className={'w-req-data-headers' + getHide(isTreeView)}>
            <table className="table">
              <thead>
                <tr onClick={self.orderBy} onContextMenu={self.onHeadCtxMenu}>
                  <th className="order" data-name="order" style={hasSort ? { color: 'var(--c-link)' } : null}>#</th>
                  {columnList.map(self.renderColumn)}
                </tr>
              </thead>
            </table>
          </div>
          <div
            ref="container"
            tabIndex="0"
            onContextMenu={self.onContextMenu}
            onKeyDown={self.onReplay}
            style={util.getFilteredBg(
              dataCenter.hashFilterObj || filterText || state.filterType
            )}
            className={
              'w-req-data-list fill' + (isTreeView ? ' w-tree-view-list' : '')
            }
            onDragStart={self.onDragStart}
          >
            <AutoSizer ref="content">
              {function (size) {
                return (
                  <List
                    ref="list"
                    rowHeight={isTreeView ? TREE_ROW_HEIGHT : 28}
                    width={size.width}
                    height={size.height}
                    rowCount={len}
                    rowRenderer={function (options) {
                      var index = options.index;
                      var item = list[index];
                      if (composerReqId && item.id === composerReqId.reqId) {
                        hasChanged = true;
                        self.showViewInspectorsBtn(true);
                      }
                      if (isTreeView) {
                        if (self.startIndex == null) {
                          self.startIndex = index;
                        }
                        self.endIndex = index;
                        return self.renderTreeNode(item, options);
                      }
                      var order = hasKeyword ? index + 1 : item.order;
                      !hasChanged && index === len - 1 && self.showViewInspectorsBtn(false);
                      return (
                        <Row
                          style={options.style}
                          key={options.key}
                          order={order}
                          columnList={columnList}
                          draggable={draggable}
                          notQuery={notQuery}
                          item={item}
                        />
                      );
                    }}
                  />
                );
              }}
            </AutoSizer>
          </div>
        </div>
        <BackToBottomBtn ref="backBtn" hide={isTreeView} onClick={self.autoRefresh} />
        <FilterInput
          ref="filterInput"
          placeholder="Filter: URL, m:method, s:status, h:header, b:body ..."
          onKeyDown={self.onFilterKeyDown}
          onChange={self.onFilterChange}
          wStyle={colStyle}
          addonHints={HINTS}
          onFilterTypeChange={self.onFilterTypeChange}
          hintKey="networkHintList"
        />
        <ContextMenu onClick={self.onClickContextMenu} ref="contextMenu" />
        <ContextMenu onClick={self.onClickHeadMenu} ref="headContextMenu" />
        <QRCodeDialog ref="qrcodeDialog" />
        <Dialog ref="saveSessions" wstyle="w-choose-type">
          <ModalHeader>
            Save Sessions
          </ModalHeader>
          <div className="modal-body">
            <label className="w-choose-label w-save-sessions-label">
              Save as
              <Input
                ref="sessionsName"
                onChange={self.filterSessionsName}
                onKeyDown={self.saveSessions}
                placeholder="Enter filename (optional)"
                className="form-control"
                maxLength={MAX_LEN}
                value={state.sessionsName || ''}
              />
            </label>
          </div>
          <ModalFooter>
            <button
              type="button"
              onKeyDown={self.saveSessions}
              tabIndex="0"
              onMouseDown={preventInputBlur}
              className="btn btn-primary"
              onClick={self.saveSessions}
            >
              Save
            </button>
          </ModalFooter>
        </Dialog>
      </div>
    );
  }
});

module.exports = ReqData;
