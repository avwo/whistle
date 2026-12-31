var React = require('react');
var HelpIcon = require('./help-icon');
var ruleMixin = require('./rule-mixin');
var removeSpaces = require('./util').removeSpaces;
var FormItem = require('./form-item');
var Input = require('./input');

function filterNum(str) {
  return str.replace(/\D+/g, '');
}

var DebugRule = React.createClass({
  mixins: [ruleMixin],
  getInitialState: function() {
    return {
      disabledWeinre: true,
      disabledLog: true,
      disabledReqDelay: true,
      disabledResDelay: true,
      disabledReqSpeed: true,
      disabledResSpeed: true,
      abortReq: false,
      abortRes: false,
      weinreId: '',
      logId: '',
      reqDelay: '',
      resDelay: '',
      reqSpeed: '',
      resSpeed: ''
    };
  },
  handleChange: function() {
    var self = this;
    var state = self.state;
    var rules = [];
    if (!state.disabledWeinre) {
      rules.push('weinre://' + state.weinreId);
    }
    if (!state.disabledLog) {
      rules.push('log://' + state.logId);
    }
    if (!state.disabledReqDelay && state.reqDelay) {
      rules.push('reqDelay://' + state.reqDelay);
    }
    if (!state.disabledResDelay && state.resDelay) {
      rules.push('resDelay://' + state.resDelay);
    }
    if (!state.disabledReqSpeed && state.reqSpeed) {
      rules.push('reqSpeed://' + state.reqSpeed);
    }
    if (!state.disabledResSpeed && state.resSpeed) {
      rules.push('resSpeed://' + state.resSpeed);
    }
    if (state.abortReq) {
      rules.push('enable://abortReq');
    }
    if (state.abortRes) {
      rules.push('enable://abortRes');
    }
    rules = rules.join(' ');
    if (self._curRules !== rules) {
      self._curRules = rules;
      self.props.onChange(rules);
    }
  },
  onNumChange: function(e, key) {
    this.onStateChange(key, filterNum(e.target.value));
  },
  onAbortReqChange: function(e) {
    this.onStateChange('abortReq', e.target.checked);
  },
  onAbortResChange: function(e) {
    this.onStateChange('abortRes', e.target.checked);
  },
  onWeinreIdChange: function(e) {
    this.onStateChange('weinreId', removeSpaces(e.target.value));
  },
  onLogIdChange: function(e) {
    this.onStateChange('logId', removeSpaces(e.target.value));
  },
  onReqDelayChange: function(e) {
    this.onNumChange(e, 'reqDelay');
  },
  onResDelayChange: function(e) {
    this.onNumChange(e, 'resDelay');
  },
  onReqSpeedChange: function(e) {
    this.onNumChange(e, 'reqSpeed');
  },
  onResSpeedChange: function(e) {
    this.onNumChange(e, 'resSpeed');
  },
  render: function() {
    var self = this;
    var hide = self.props.hide;
    var state = self.state;
    var disabledWeinre = state.disabledWeinre;
    var disabledLog = state.disabledLog;
    var disabledReqDelay = state.disabledReqDelay;
    var disabledResDelay = state.disabledResDelay;
    var disabledReqSpeed = state.disabledReqSpeed;
    var disabledResSpeed = state.disabledResSpeed;
    var renderBox = self.renderBox;

    return (
      <div className={'w-rules-form' + (hide ? ' w-hide' : '')}>
        <FormItem>
          <label className="w-75">
            {renderBox(!disabledWeinre, 'disabledWeinre')}
            Weinre
          </label>
          <Input disabled={disabledWeinre} value={state.weinreId} type="text"
            className="form-control w-weinre-id" maxLength="32" placeholder="Enter weinre id (optional)" onChange={self.onWeinreIdChange} />
          <HelpIcon title="View the DOM structure of web pages" docsUrl="rules/weinre.html" className="ml-10" />
        </FormItem>
        <FormItem>
          <label className="w-75">
            {renderBox(!disabledLog, 'disabledLog')}
            Log
          </label>
          <Input disabled={disabledLog} value={state.logId} type="text"
            className="form-control w-log-id" maxLength="32" placeholder="Enter log id (optional)" onChange={self.onLogIdChange} />
          <HelpIcon title="View the console output of web pages" docsUrl="rules/log.html" className="ml-10" />
        </FormItem>
        <FormItem>
          <label className="w-175">
            {renderBox(!disabledReqDelay, 'disabledReqDelay')}
            Delay Request
          </label>
          <Input disabled={disabledReqDelay} value={state.reqDelay} type="text"
            className="form-control w-200" maxLength="7" placeholder="Enter request delay (ms)" onChange={self.onReqDelayChange} />
          <span className="ml-5">ms</span>
          <HelpIcon docsUrl="rules/reqDelay.html" className="ml-10" />
        </FormItem>
        <FormItem>
          <label className="w-175">
            {renderBox(!disabledResDelay, 'disabledResDelay')}
            Delay Response
          </label>
          <Input disabled={disabledResDelay} value={state.resDelay} type="text"
            className="form-control w-200" maxLength="7" placeholder="Enter response delay (ms)" onChange={self.onResDelayChange} />
          <span className="ml-5">ms</span>
          <HelpIcon docsUrl="rules/resDelay.html" className="ml-10" />
        </FormItem>
        <FormItem>
          <label className="w-175">
            {renderBox(!disabledReqSpeed, 'disabledReqSpeed')}
            Limit Request Speed
          </label>
          <Input disabled={disabledReqSpeed} value={state.reqSpeed} type="text"
            className="form-control w-200" maxLength="7" placeholder="Enter request speed (kb/s)" onChange={self.onReqSpeedChange} />
          <span className="ml-5">kb/s</span>
          <HelpIcon docsUrl="rules/reqSpeed.html" className="ml-10" />
        </FormItem>
        <FormItem>
          <label className="w-175">
            {renderBox(!disabledResSpeed, 'disabledResSpeed')}
            Limit Response Speed
          </label>
          <Input disabled={disabledResSpeed} value={state.resSpeed} type="text"
            className="form-control w-200" maxLength="7" placeholder="Enter response speed (kb/s)" onChange={self.onResSpeedChange} />
          <span className="ml-5">kb/s</span>
          <HelpIcon docsUrl="rules/resSpeed.html" className="ml-10" />
        </FormItem>
        <FormItem>
          <label>
            {renderBox(state.abortReq, 'abortReq', self.onEnableCheckChange)}
            Abort Request
            <HelpIcon docsUrl="rules/enable.html" className="ml-10" />
          </label>
        </FormItem>
        <FormItem>
          <label>
            {renderBox(state.abortRes, 'abortRes', self.onEnableCheckChange)}
            Abort Response
            <HelpIcon docsUrl="rules/enable.html" className="ml-10" />
          </label>
        </FormItem>
      </div>
    );
  }
});

module.exports = DebugRule;
