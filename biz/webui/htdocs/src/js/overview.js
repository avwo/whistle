require('../css/overview.css');
var React = require('react');
var columns = require('./columns');
var util = require('./util');
var storage = require('./storage');
var Properties = require('./properties');
var dataCenter = require('./data-center');
var HelpIcon = require('./help-icon');
var MatchedRule = require('./matched-rule');


var getCss = function(val) {
  return {
    className: 'w-overview-tl',
    style: {
      '--overview-bg': 'var(' + val + ')'
    }
  };
};
var WIDTH_VAR = '--overview-width';
var LEFT_VAR = '--overview-left';
var MATCH_RULES_KEY = 'showOnlyMatchRules';
var getProperty = util.getProperty;
var OVERVIEW = [
  'URL',
  'Upstream URL',
  'Method',
  'Http Version',
  'Status Code',
  'Status Message',
  'Client IP',
  'Client Port',
  'Client ID',
  'Server IP',
  'Server Port',
  'Request Body',
  'Response Body',
  'Content Encoding',
  'Start Date',
  'TTFB',
  'DNS',
  'Request',
  'Response',
  'Download',
  'Total Duration'
];
var OVERVIEW_PROPS = [
  'url',
  'realUrl',
  'req.method',
  'req.httpVersion',
  'res.statusCode',
  'res.statusMessage',
  'req.ip',
  'req.port',
  'clientId',
  'res.ip',
  'res.port',
  'req.size',
  'res.size',
  'contentEncoding'
];
var CSS_MAP = {
  'TTFB': getCss('--b-active'),
  'DNS': getCss('--b-tl-dns'),
  'Request': getCss('--b-tl-req'),
  'Response': getCss('--b-tl-res'),
  'Download': getCss('--b-tl-load')
};
var DEFAULT_OVERVIEW_MODAL = {};


function getTime(time) {
  return time === '-' ? '' : time;
}

OVERVIEW.forEach(function (name) {
  DEFAULT_OVERVIEW_MODAL[name] = '';
});

var Overview = React.createClass({
  getInitialState: function () {
    return {
      showOnlyMatchRules: storage.get(MATCH_RULES_KEY) == 1
    };
  },
  shouldComponentUpdate: util.scu,
  componentDidMount: function () {
    var self = this;
    var container = self.refs.container;
    util.on('overviewScrollTop', function () {
      if (!util.getBool(self.props.hide)) {
        container.scrollTop = 0;
      }
    });
  },
  showOnlyMatchRules: function (e) {
    var showOnlyMatchRules = e.target.checked;
    storage.set(MATCH_RULES_KEY, showOnlyMatchRules ? 1 : 0);
    this.setState({
      showOnlyMatchRules: showOnlyMatchRules
    });
  },
  updateCssMap: function () {
    util.toKeys(CSS_MAP).forEach(function (name) {
      CSS_MAP[name].style[WIDTH_VAR] = 0;
    });
    var modal = this.props.modal;
    if (!modal || !modal.url) {
      return;
    }
    var startTime = modal.startTime;
    var total = modal.endTime - startTime;
    if (!(total > 0)) {
      return;
    }
    var requestTime = modal.requestTime;
    var responseTime = modal.responseTime;
    var dnsTime = modal.dnsTime;

    CSS_MAP['TTFB'].style[WIDTH_VAR] = modal.ttfb * 100 / total + '%';
    var width = (dnsTime - startTime) * 100 / total + '%';
    CSS_MAP['DNS'].style[WIDTH_VAR] = width;

    var style = CSS_MAP['Request'].style;
    style[LEFT_VAR] = width;
    style[WIDTH_VAR] = (requestTime - dnsTime) * 100 / total + '%';

    style = CSS_MAP['Response'].style;
    style[LEFT_VAR] = (requestTime - startTime) * 100 / total + '%';
    style[WIDTH_VAR] = (responseTime - requestTime) * 100 / total + '%';

    style = CSS_MAP['Download'].style;
    style[LEFT_VAR] = (responseTime - startTime) * 100 / total + '%';
    style[WIDTH_VAR] = (modal.endTime - responseTime) * 100 / total + '%';
  },
  render: function () {
    var overviewModal = DEFAULT_OVERVIEW_MODAL;
    var self = this;
    var modal = self.props.modal;
    var rawUrl;
    var showOnlyMatchRules = self.state.showOnlyMatchRules;

    if (modal) {
      overviewModal = {};
      rawUrl = util.getRawUrl(modal);
      OVERVIEW.forEach(function (name, i) {
        var prop = OVERVIEW_PROPS[i];
        if (prop) {
          var value = getProperty(modal, prop);
          if (value && prop === 'res.ip') {
            value = util.getServerIp(modal);
          } else if (!value && prop === 'clientId') {
            value = getProperty(modal, 'req.headers.x-whistle-client-id');
          }
          var isFinalUrl = prop == 'realUrl';
          if (value != null) {
            if (prop == 'req.size' || prop == 'res.size') {
              value = util.formatSize(value, value ? getProperty(modal, prop.substring(0, 4) + 'unzipSize') : -1);
            } else if (isFinalUrl) {
              if (value == modal.url) {
                value = '';
              } else if (modal.isHttps) {
                value = 'tunnel://' + value;
              }
            } else if (modal.isHttps && prop === 'url') {
              value = 'tunnel://' + value;
            }
          } else if (prop == 'res.statusMessage') {
            value = util.getStatusMessage(modal.res);
          }
          var loc = isFinalUrl && getProperty(modal, 'res.headers.location');
          overviewModal[name] = value;
          if (loc) {
            var statusCode = getProperty(modal, 'res.statusCode');
            if (loc && (statusCode == 301 || statusCode == 302  || statusCode == 303 ||
              statusCode == 307 || statusCode == 308)) {
              overviewModal['Redirect URL'] = loc;
            }
          }
        } else {
          var lastIndex = OVERVIEW.length - 1;
          var time;
          switch (name) {
          case OVERVIEW[lastIndex - 6]:
            time = util.toDateStr(modal.startTime);
            break;
          case OVERVIEW[lastIndex - 5]:
            time = modal.ttfb >= 0 ? modal.ttfb + 'ms' : '';
            break;
          case OVERVIEW[lastIndex - 4]:
            time = getTime(modal.dns);
            break;
          case OVERVIEW[lastIndex - 3]:
            if (modal.requestTime) {
              time = getTime(modal.request);
              var protocol = modal.protocol;
              if (util.isStr(protocol) && protocol.indexOf('>') !== -1) {
                var diffTime = modal.httpsTime - modal.dnsTime;
                if (diffTime > 0) {
                  time +=
                      ' - ' +
                      diffTime +
                      'ms(' +
                      protocol +
                      ') = ' +
                      (modal.requestTime - modal.httpsTime) +
                      'ms';
                }
              }
            }
            break;
          case OVERVIEW[lastIndex - 2]:
            time = getTime(modal.response);
            break;
          case OVERVIEW[lastIndex - 1]:
            time = getTime(modal.download);
            break;
          case OVERVIEW[lastIndex]:
            time = getTime(modal.time);
            if (modal.endTime) {
              time = modal.endTime - modal.startTime + 'ms';
            }
            break;
          }
          overviewModal[name] = time;
        }
      });
      var custom1 = columns.getColumn('custom1');
      var custom2 = columns.getColumn('custom2');
      if (modal.sniPlugin) {
        overviewModal['SNI Plugin'] = modal.sniPlugin;
      }
      if (custom1.selected) {
        overviewModal[(dataCenter.custom1 || 'Custom1') + ' '] = modal.custom1;
      }

      if (custom2.selected) {
        overviewModal[(dataCenter.custom2 || 'Custom2') + '  '] = modal.custom2;
      }
    }
    self.updateCssMap();

    return (
      <div
        ref="container"
        className={
          'fill v-box w-detail-ctn w-overview' +
          util.getHide(util.getBool(self.props.hide))
        }
      >
        <Properties
          modal={overviewModal}
          rawName="Original URL"
          rawValue={rawUrl}
          showEnableBtn={modal && !modal.importedData}
          cssMap={CSS_MAP}
        />
        <p
          className="w-overview-title"
          style={util.getFilteredBg(showOnlyMatchRules)}
        >
          <HelpIcon docsUrl="rules/protocols.html" />
          All Rules
          <label>
            <input
              checked={showOnlyMatchRules}
              onChange={self.showOnlyMatchRules}
              className="mr-5"
              type="checkbox"
            />
            Show matching rules only
          </label>
        </p>
        <MatchedRule
          showOnlyMatchRules={showOnlyMatchRules}
          modal={modal}
        />
      </div>
    );
  }
});

module.exports = Overview;
