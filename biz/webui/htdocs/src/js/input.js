var React = require('react');

// 需要特殊处理，不然不会触发 compositionend
var Input = React.createClass({
  componentWillReceiveProps: function(nextProps) {
    var input = this.input;
    var value = nextProps.value || '';
    if (!this.isComposing && input && input.value !== value) {
      input.value = value;
    }
  },
  onChange: function(e) {
    if (!this.isComposing) {
      this.props.onChange(e);
    }
  },
  onStart: function() {
    this.isComposing = true;
  },
  onEnd: function(e) {
    this.isComposing = false;
    this.props.onChange(e);
  },
  componentDidMount: function() {
    var self = this;
    var input = self.refs.input;
    self.input = input;
    input.value = self.props.value || '';
  },
  render: function() {
    var self = this;

    return (
      <input
        {...self.props}
        ref="input"
        value={undefined}
        onChange={self.onChange}
        onCompositionStart={self.onStart}
        onCompositionEnd={self.onEnd} />
    );
  }
});

module.exports = Input;
