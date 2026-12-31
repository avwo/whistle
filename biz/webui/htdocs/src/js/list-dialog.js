require('../css/list-dialog.css');
var React = require('react');
var util = require('./util');
var Dialog = require('./dialog');
var Tabs = require('./tabs');
var RuleList = require('./rule-list');
var parseRules = require('./parse-rules');
var dataCenter = require('./data-center');
var Icon = require('./icon');
var CloseBtn = require('./close-btn');
var ModalHeader = require('./modal-header');
var DismissBtn = require('./dismiss-btn');
var Input = require('./input');

var TEMP_LINK_RE_G = /(?:^|\s)(?:[\w-]+:\/\/)?<?temp\/([\da-z]{64})(?:\.[\w-]+)?(?:$|\s)>?/mg;
var createObj = util.createObj;

var ListDialog = React.createClass({
  getInitialState: function () {
    return {
      checkedItems: createObj(),
      checkedRuleList: [],
      ruleListLen: 0,
      filename: '',
      tabs: [
        {
          icon: 'file',
          name: 'Rule Files',
          active: true
        },
        {
          icon: 'list',
          name: 'Rule Items'
        }
      ]
    };
  },
  shouldComponentUpdate: util.scuDlg,
  onChange: function (e) {
    var target = e.target;
    var name = target.parentNode.title;
    var checkedItems = this.state.checkedItems;
    if (target.checked) {
      checkedItems[name] = 1;
    } else {
      delete checkedItems[name];
    }
    this.setState({ checkedItems: checkedItems });
  },
  filterFilename: function (e) {
    this.setState({ filename: util.formatFilename(e.target.value) });
  },
  getInputValue: function () {
    return util.formatFilename(this.state.filename.trim());
  },
  getRuleList: function (cb) {
    var self = this;
    var rulesModal = self.state.rulesModal;
    var allValues = createObj();
    var checkedList = self.state.checkedRuleList;
    var allList = createObj();
    var addValues = function(values) {
      Object.keys(values).forEach(function(key) {
        if (allValues[key] === undefined && values[key] !== undefined) {
          allValues[key] = values[key];
        }
      });
    };
    rulesModal.list.forEach(function(item, i) {
      if (i && item.checked) {
        addValues(item.rawValues);
      }
      item.rules.forEach(function(rule) {
        allList[rule.join(' ')] = true;
      });
    });
    var defaultItem = rulesModal.list[0];
    if (defaultItem && defaultItem.checked) {
      addValues(defaultItem.rawValues);
    }

    var rules = checkedList.filter(function(line) {
      return allList[line];
    }).join('\n');
    var values = [];
    var files = [];
    rules.replace(/\{([^\s}]+)\}/g, function (_, key) {
      var val = allValues[key];
      if (values.indexOf(val) === -1) {
        values.push(val);
      }
    }).replace(TEMP_LINK_RE_G, function (_, filename) {
      if (files.indexOf(filename) === -1 && files.length < 11) {
        files.push(filename);
      }
    });
    values = values.join('\n');
    if (values) {
      rules += '\n\n' + values;
    }
    var newVals;
    var filename = self.getInputValue() || 'rules_items_' + util.formatDate() + '.txt';
    var execCb = function() {
      cb([rules, newVals || {}], filename);
    };
    if (files.length) {
      dataCenter.getTempFile({ files: files.join() }, function (result) {
        var list = result && result.list;
        if (list && list.length) {
          newVals = {
            isFile: true,
            base64: list.shift(),
            list: list
          };
        }
        execCb();
      });
    } else {
      execCb();
    }
  },
  isRuleList: function () {
    return this.state.tabs[1].active;
  },
  onConfirm: function (e) {
    if (e.target.disabled) {
      return;
    }
    var self = this;
    var refs = self.refs;
    refs.dialog.hide();
    if (self.isRuleList()) {
      return self.getRuleList(function (data, filename) {
        util.download(data, filename);
      });
    }
    var data = self.state.checkedItems;
    var form = refs.exportData;
    refs.exportName.value = self.state.filename.trim();
    refs.data.value = util.strfy(data);
    form.submit();
    self.setState({ filename: '' });
  },
  getExportData: function(cb) {
    var self = this;
    if (self.isRuleList()) {
      self.getRuleList(cb);
    } else {
      cb(self.state.checkedItems);
    }
  },
  show: function (selectedList) {
    var self = this;
    var props = self.props;
    var list = props.list || [];
    var rulesModal = self.getRulesModal();

    self.refs.dialog.show();
    if (selectedList) {
      if (selectedList && util.isStr(selectedList)) {
        selectedList = [selectedList];
      }
      var checkedItems = createObj();
      if (util.isArr(selectedList)) {
        selectedList.forEach(function(name) {
          if (list.indexOf(name) !== -1) {
            checkedItems[name] = 1;
          }
        });
      }
      self.setState({ checkedItems: checkedItems });
    }
    !props.onConfirm && setTimeout(function () {
      util.focus(self.refs.filename);
    }, 500);

    if (rulesModal) {
      var ruleListLen = 0;
      var map = createObj();
      var modal = self.state.rulesModal;
      list = rulesModal.list.map(function(name) {
        var item = rulesModal.get(name);
        var data = parseRules(item.value) || { rules: [], values: createObj(), rawValues: createObj() };
        var oldData = modal && modal.map[name];
        data.name = name;
        data.checked = oldData && oldData.checked;
        map[name] = data;
        ruleListLen += data.rules.length;
        return data;
      });
      self.setState({
        rulesModal: {
          list: list,
          map: map
        },
        ruleListLen: ruleListLen
      });
    }
  },
  hide: function() {
    this.refs.dialog.hide();
  },
  onTabChange: function (tab) {
    var tabs = this.state.tabs;
    tabs.forEach(function (t) {
      t.active = false;
    });
    tab.active = true;
    this.setState({ tabs: tabs });
  },
  getRulesModal: function() {
    var props = this.props;
    return props.name === 'rules' && props.modal;
  },
  onCheckedRuleChange: function (list) {
    this.setState({checkedRuleList: list});
  },
  checkAll: function (e) {
    var list = this.props.list;
    if (!list || !list.length) {
      return;
    }
    var checkedItems = createObj();
    if (e.target.checked) {
      list.forEach(function (name) {
        checkedItems[name] = 1;
      });
    }
    this.setState({ checkedItems: checkedItems });
  },
  checkItem: function(e, item) {
    item.checked = e.target.checked;
    this.setState({});
  },
  onShare: function(err) {
    if (!err) {
      this.refs.dialog.hide();
      this.setState({ filename: '' });
    }
  },
  render: function () {
    var self = this;
    var state = self.state;
    var props = self.props;
    var tabs = state.tabs;
    var ruleListLen = state.ruleListLen;
    var rulesModal = state.rulesModal;
    var list = props.list || [];
    var listLen = list.length;
    var checkedItems = state.checkedItems;
    var checkedNames = util.toKeys(checkedItems);
    var selectedCount = rulesModal && tabs[1].active ? state.checkedRuleList.length : checkedNames.length;
    var pageName = props.name;
    var tips = selectedCount ? props.tips : null;
    var onConfirm = props.onConfirm;
    var isRules = props.isRules;
    var checkedAll = listLen && list.every(function (name) {
      return checkedNames.indexOf(name) !== -1;
    });

    return (
      <Dialog ref="dialog" wclassName="w-list-dialog">
        <ModalHeader>{props.title}</ModalHeader>
        <div className="modal-body">
          {props.title ? null : <CloseBtn />}
          {rulesModal ? <Tabs tabs={tabs} onChange={self.onTabChange} /> : null}
          <div className={'mt-10' + util.getHide(!tabs[0].active)}>
            <div className="w-list-wrapper">
              {list.map(function (name, i) {
                if (!i && isRules) {
                  return;
                }
                return (
                  <label title={name} key={name}>
                    <input
                      onChange={self.onChange}
                      type="checkbox"
                      checked={!!checkedItems[name]}
                    />
                    {util.isGroup(name) ? <Icon name="triangle-right" className="w-list-group-icon" /> : null}
                    {name}
                  </label>
                );
              })}
            </div>
            {tips ? <h5 className="w-list-tips-title">{tips}</h5> : null}
          </div>
          {rulesModal ? <RuleList modal={rulesModal} hide={!tabs[1].active} onChange={self.onCheckedRuleChange} /> : null}
          {tips ? <div className="w-list-tips">
              {
                checkedNames.map(function(name) {
                  return (
                    <span key={name}>
                      {util.isGroup(name) ? <Icon name="triangle-right" className="w-list-group-icon" /> : null}
                      {name}
                    </span>
                  );
                })
              }
            </div> : (onConfirm && !rulesModal ? null : <p style={{marginTop: 10, marginBottom: 5, whiteSpace: 'nowrap'}}>
                Save as
                <Input
                  ref="filename"
                  value={state.filename}
                  onChange={self.filterFilename}
                  style={{ width: 812, display: 'inline-block' }}
                  className="form-control ml-5"
                  placeholder="Enter filename (optional)"
                />
              </p>)}
        </div>
        <div className="modal-footer">
        {onConfirm ? null : <label className={'w-kv-check-all' + util.getHide(tabs[1].active)}>
          <input type="checkbox" checked={checkedAll} onChange={self.checkAll} disabled={!listLen} />
          Select all
        </label>}
          <DismissBtn />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selectedCount}
            onMouseDown={util.preventBlur}
            onClick={onConfirm ? function() {
              onConfirm(checkedNames);
            } : self.onConfirm}
          >
            {onConfirm ? 'Confirm' : 'Export' + ' (' + selectedCount + ' / ' + (tabs[1].active ?  ruleListLen : listLen) + ')'}
          </button>
        </div>
        <form
          action={'cgi-bin/' + pageName + '/export'}
          ref="exportData"
          style={util.HIDE_STYLE}
          target="dlFrame"
        >
          <input ref="exportName" type="hidden" name="filename" />
          <input ref="data" type="hidden" name={pageName} />
        </form>
      </Dialog>
    );
  }
});

module.exports = ListDialog;
