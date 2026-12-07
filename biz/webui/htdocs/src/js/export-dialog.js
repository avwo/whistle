var React = require('react');
var Dialog = require('./dialog');
var ShareViaUrlBtn = require('./share-via-url-btn');
var util = require('./util');
var ModalHeader = require('./modal-header');
var ModalFooter = require('./modal-footer');
var Input = require('./input');

var ExportDialog = React.createClass({
  getInitialState: function () {
    return { filename: '' };
  },
  show: function (name, data) {
    var self = this;
    self.refs.dialog.show();
    setTimeout(function () {
      util.focus(self.refs.input);
    }, 500);
    name = name || 'network';
    self.setState({
      name: name,
      title: util.getDialogTitle(name, 'Export'),
      data: data
    });
  },
  getInputValue: function() {
    return util.formatFilename(this.state.filename.trim());
  },
  getFilename: function () {
    var name = this.state.name;
    var suffix = name === 'console' || name === 'server' ? '.log' : '.txt';
    var filename = this.getInputValue();
    if (filename) {
      if (!/\.(txt|json)/i.test(filename)) {
        filename += suffix;
      }
      return filename;
    }
    switch (name) {
    case 'networkSettings':
      filename = 'network_settings_';
      break;
    case 'composer':
      filename = 'composer_';
      break;
    case 'console':
      filename = 'console_';
      break;
    case 'server':
      filename = 'server_';
      break;
    case 'rulesSettings':
      filename = 'rules_settings_';
      break;
    case 'valuesSettings':
      filename = 'values_settings_';
      break;
    case 'mock':
      filename = 'rules_items_';
      break;
    default:
      filename = 'network_';
    }
    return filename + util.formatDate() + suffix;
  },
  hide: function () {
    this.refs.dialog.hide();
  },
  export: function(e) {
    if (util.checkSubmit(e)) {
      return;
    }
    var self = this;
    var data = self.state.data;
    if (util.isFunc(data)) {
      data = data();
    }
    self.hide();
    util.download(data, self.getFilename());
    self.setState({ filename: '' });
  },
  filterFilename: function (e) {
    this.setState({ filename: util.formatFilename(e.target.value) });
  },
  onShare: function(err) {
    if (!err) {
      this.hide();
      this.setState({ filename: '' });
    }
  },
  shouldComponentUpdate: util.scuDlg,
  render: function () {
    var self = this;
    var state = self.state;

    return (
      <Dialog ref="dialog" wstyle="w-ie-dialog">
        <ModalHeader>
          {state.title}
        </ModalHeader>
        <div className="modal-body">
          <Input
            ref="input"
            value={state.filename}
            onChange={self.filterFilename}
            onKeyDown={self.export}
            placeholder="Enter filename (optional)"
            className="form-control"
            maxLength="64"
          />
        </div>
        <ModalFooter>
          <ShareViaUrlBtn type={state.name} data={state.data} getFilename={self.getInputValue} onComplete={self.onShare} />
          <button
            type="button"
            className="btn btn-primary"
            data-dismiss="modal"
            onClick={self.export}
          >
            Export
          </button>
        </ModalFooter>
      </Dialog>
    );
  }
});

module.exports = ExportDialog;
