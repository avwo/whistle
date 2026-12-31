var $ = require('jquery');
var React = require('react');
var JSONTree = require('./components/json-tree');
var ExpandCollapse = require('./expand-collapse');
var util = require('./util');
var dataCenter = require('./data-center');
var FilterInput = require('./filter-input');
var DropDown = require('./dropdown');
var storage = require('./storage');
var BackToBottomBtn = require('./back-to-bottom-btn');
var LogMixin = require('./log-mixin');

var VIEW_KEY = window.Symbol('view');
var isStr = util.isStr;
var addEvent = util.on;
var getHide = util.getHide;

function parseLog(log, expandRoot) {
  var cache = log[VIEW_KEY];
  var cacheKey = expandRoot ? '_expanded' : '_collapsed';
  if (cache && cache[cacheKey]) {
    return cache[cacheKey];
  }
  if (!cache) {
    cache = log[VIEW_KEY] = {};
  }
  try {
    var logText = [];
    var data = JSON.parse(log.text);
    var hasNonStr = data.some(function (obj) {
      return !isStr(obj) || obj === 'undefined';
    });
    cache[cacheKey] = data.map(function (data) {
      if (isStr(data) && data !== 'undefined') {
        data = hasNonStr ? '"' + data + '"' : data;
        logText.push(data);
        return <ExpandCollapse text={data} />;
      }
      if (!util.isObj(data)) {
        data = String(data);
        logText.push(data);
        return (
          <ExpandCollapse
            wStyle={{ color: 'var(--c-has)' }}
            text={data}
          />
        );
      }
      logText.push(util.stringify(data));
      return (
        <JSONTree
          data={data}
          onSearch={function() {
            util.showJSONDialog(data);
          }}
          shouldExpandNode={expandRoot ? undefined : false}
        />
      );
    });
    log[LogMixin.LOG_TEXT_KEY] = logText.join(' ');
    return cache[cacheKey];
  } catch (e) {}
  var fallback = <ExpandCollapse text={log.text} />;
  cache[cacheKey] = fallback;
  return fallback;
}

function getLogInfo(log, level) {
  var result = ['Level: ' + level];
  if (log.logId) {
    result.unshift('LogID: ' + log.logId);
  }
  return ' (' + result.join(', ') + ')';
}

var Console = React.createClass({
  name: 'console',
  mixins: [LogMixin],
  getInitialState: function () {
    return {
      scrollToBottom: true,
      logIdList: [{
        value: '',
        text: 'All Logs'
      }],
      logs: [],
      logId: '',
      levels: [
        {
          value: '',
          text: 'All Levels'
        },
        {
          value: 'debug',
          text: 'Debug'
        },
        {
          value: 'info',
          text: 'Info'
        },
        {
          value: 'warn',
          text: 'Warn'
        },
        {
          value: 'error',
          text: 'Error'
        },
        {
          value: 'fatal',
          text: 'Fatal'
        }
      ],
      expandRoot: storage.get('expandJsonRoot') != 1
    };
  },
  componentDidMount: function () {
    var self = this;
    self.container = self.refs.container;
    self.content = self.refs.logContent;

    addEvent('uploadLogs', self.handleImport);
    dataCenter.on('log', self.updateLogs);

    addEvent('consoleImportFile', function (_, file) {
      self.importFile(file);
    });
    addEvent('consoleImportData', function (_, data) {
      self.importData(data);
    });

    $(self.container).on('scroll', self.handleScroll);
  },
  changeLogId: function (option) {
    this.showLogId(option.value);
  },
  clearLogs: function () {
    dataCenter.clearLogList();
    this.setState({ logs: [] });
  },
  handleAction: function (type) {
    if (type === 'top') {
      return this.scrollTop();
    }
    if (type === 'bottom') {
      return this.autoRefresh();
    }
    if (type === 'pause') {
      dataCenter.pauseConsoleRecord();
      return;
    }
    var refresh = type === 'refresh';
    dataCenter.stopConsoleRecord(!refresh);
    if (refresh) {
      return this.autoRefresh();
    }
  },
  onBeforeShow: function () {
    this.showLogId(this.state.logId);
  },
  showLogId: function (id) {
    var options = dataCenter.getLogIdOptions(id);
    dataCenter.changeLogId(options.logId);
    this.setState(options);
  },
  changeExpandRoot: function (e) {
    var expandRoot = e.target.checked;
    storage.set('expandJsonRoot', expandRoot ? '' : 1);
    this.setState({ expandRoot: expandRoot });
  },
  render: function () {
    var self = this;
    var state = self.state;
    var props = self.props;
    var logs = state.logs;
    var logIdList = state.logIdList;
    var level = state.level;
    var expandRoot = state.expandRoot;
    var index = 0;

    return (
      <div className={'fill v-box w-textarea w-log ' + (props.className || '') + getHide(props.hide)}>
        <div className="w-log-action-bar">
          <DropDown
            onBeforeShow={self.onBeforeShow}
            value={state.logId}
            help={util.getDocUrl('gui/console.html')}
            onChange={self.changeLogId}
            options={logIdList}
          />
          <DropDown onChange={self.changeLevel} options={state.levels} />
          <label className="w-log-expand-root">
            <input
              type="checkbox"
              defaultChecked={expandRoot}
              onChange={self.changeExpandRoot}
            />
            Expand JSON Root
          </label>
          {self.renderActionBar(!util.hasVisibleLog(logs))}
        </div>
        <div ref="container" className="fill w-log-ctn">
          <ul ref="logContent">
            {logs.map(function (log) {
              var logLevel = log.level;
              var date =
                'Date: ' +
                util.toDateStr(log.date) +
                getLogInfo(log, logLevel.toUpperCase()) + '\r\n';
              var hide = getHide(log.hide || (level && logLevel !== level));
              if (!hide) {
                ++index;
              }
              return (
                <li
                  key={log.id}
                  className={'w-log-item w-' + logLevel + hide}
                >
                  {self.renderCopy(date, log)}
                  <pre>
                    <strong>#{index}</strong>
                    {date}
                    {parseLog(log, expandRoot)}
                  </pre>
                </li>
              );
            })}
          </ul>
        </div>
        <BackToBottomBtn ref="backBtn" onClick={self.autoRefresh} />
        <FilterInput onChange={self.handleFilterChange} />
      </div>
    );
  }
});

module.exports = Console;
