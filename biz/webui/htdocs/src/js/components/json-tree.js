var $ = require('jquery');
var React = require('react');
var ContextMenu = require('../context-menu');
var ExpandCollapse = require('../expand-collapse');
var util = require('../util');

var COLLECTION_LIMIT = 50;
var stringify = JSON.stringify;
var assign = Object.assign;
var expandRootNode = function (keyPath, data, level) {
  return level === 0;
};

var TREE_STYLE = {
  border: 0,
  padding: 0,
  margin: '0.5em 0.5em 0.5em 0.125em',
  listStyle: 'none',
  userSelect: 'none',
  backgroundColor: 'var(--c-j0)'
};
var CHILDREN_STYLE = { padding: 0, margin: 0, listStyle: 'none' };
var LABEL_STYLE = {
  display: 'inline-block',
  color: 'var(--c-jd)',
  margin: 0,
  padding: 0
};
var ARROW_CONTAINER_STYLE = {
  display: 'inline-block',
  paddingRight: '0.5em',
  cursor: 'pointer'
};
var ARROW_STYLE = {
  transition: '150ms',
  transformOrigin: '45% 50%',
  position: 'relative',
  lineHeight: '1.1em',
  fontSize: '0.75em',
  color: 'var(--c-jd)'
};
var ITEM_TYPE_STYLE = { marginLeft: '0.3em', marginRight: '0.3em' };
var VALUE_COLORS = {
  String: 'var(--c-jb)',
  Date: 'var(--c-jb)',
  BigNumber: 'var(--c-j9)',
  Number: 'var(--c-j9)',
  Boolean: 'var(--c-j9)',
  Null: 'var(--c-j8)',
  Undefined: 'var(--c-j8)',
  Function: 'var(--c-j8)',
  Symbol: 'var(--c-j8)'
};

function getType(value) {
  var type = Object.prototype.toString.call(value).slice(8, -1);
  if (type === 'Object' && typeof value[Symbol.iterator] === 'function') {
    return 'Iterable';
  }
  if (type === 'String' && value._$isNumber) {
    return 'BigNumber';
  }
  return type;
}

function isNestedType(type) {
  return type === 'Object' || type === 'Array' || type === 'Iterable' ||
    type === 'Map' || type === 'Set' || type === 'Error';
}

function getItemInfo(type, count) {
  if (type === 'Array') {
    return {
      indicator: '[]',
      text: count + ' ' + (count === 1 ? 'item' : 'items'),
      expandable: count > 0
    };
  }
  if (type === 'Iterable' || type === 'Map' || type === 'Set') {
    return {
      indicator: '()',
      text: count + ' ' + (count === 1 ? 'entry' : 'entries'),
      expandable: count > 0
    };
  }
  return {
    indicator: type === 'Error' ? 'Error()' : '{}',
    text: count + ' ' + (count !== 1 ? 'keys' : 'key'),
    expandable: count > 0
  };
}

function getRangeEntries(from, to, readItem) {
  var entries = [];
  for (var i = from; i <= to; i++) {
    entries.push(readItem(i));
  }
  return entries;
}

function getCollection(type, value, sortObjectKeys, limit, from, to) {
  var keys;
  var count;
  var readItem;

  if (type === 'Object') {
    keys = Object.getOwnPropertyNames(value);
    if (sortObjectKeys) {
      keys.sort(sortObjectKeys === true ? undefined : sortObjectKeys);
    }
    count = keys.length;
    readItem = function (i) {
      return { key: keys[i], value: value[keys[i]] };
    };
  } else if (type === 'Array') {
    count = value.length;
    readItem = function (i) {
      return { key: i, value: value[i] };
    };
  } else if (isNestedType(type)) {
    keys = Array.from(value);
    count = keys.length;
    readItem = function (i) {
      var item = keys[i];
      if (type === 'Map' && Array.isArray(item)) {
        return { key: item[0], value: item[1] };
      }
      return { key: i, value: item };
    };
  } else {
    return { count: 0, entries: [] };
  }

  if (from || to < count - 1) {
    return {
      count: count,
      entries: getRangeEntries(from, Math.min(to, count - 1), readItem)
    };
  }
  if (!limit || count <= limit || limit < 7) {
    return {
      count: count,
      entries: getRangeEntries(0, count - 1, readItem)
    };
  }
  var headEnd = limit - 5;
  var tailStart = count - 4;
  return {
    count: count,
    entries: getRangeEntries(0, headEnd - 1, readItem)
      .concat([{ range: true, from: headEnd, to: tailStart - 1 }])
      .concat(getRangeEntries(tailStart, count - 1, readItem))
  };
}

function formatValue(type, value) {
  switch (type) {
    case 'BigNumber':
      return value.toString();
    case 'String':
      return '"' + value + '"';
    case 'Boolean':
      return value ? 'true' : 'false';
    case 'Date':
      return value.toISOString();
    case 'Null':
      return 'null';
    case 'Undefined':
      return 'undefined';
    case 'Function':
    case 'Symbol':
      return value.toString();
    default:
      return value;
  }
}

function renderEntries(entries, props) {
  return entries.map(function (entry) {
    if (entry.range) {
      return <RangeNode key={'range-' + entry.from} nodeProps={props} from={entry.from} to={entry.to} />;
    }
    var type = getType(entry.value);
    var cache = props.circularCache;
    return (
      <JsonNode
        key={'node-' + entry.key}
        keyPath={[entry.key].concat(props.keyPath)}
        value={entry.value}
        type={type}
        nested={isNestedType(type)}
        level={props.level}
        shouldExpandNode={props.shouldExpandNode}
        sortObjectKeys={props.sortObjectKeys}
        collectionLimit={props.collectionLimit}
        circularCache={cache}
        isCircular={cache.indexOf(entry.value) !== -1}
      />
    );
  });
}

var RangeNode = React.createClass({
  getInitialState: function () {
    return { expanded: false };
  },
  componentWillReceiveProps: function (nextProps) {
    var shouldExpand = nextProps.nodeProps &&
      nextProps.nodeProps.shouldExpandNode;
    if (
      shouldExpand !== this.props.nodeProps.shouldExpandNode &&
      !shouldExpand &&
      this.state.expanded
    ) {
      this.setState({ expanded: false });
    }
  },
  handleClick: function () {
    this.setState({ expanded: !this.state.expanded });
  },
  render: function () {
    var props = this.props;
    var style = { paddingTop: '0.25em', cursor: 'pointer', color: 'var(--c-jd)' };
    if (!this.state.expanded) {
      return (
        <div style={style} onClick={this.handleClick}>
          <div style={ARROW_CONTAINER_STYLE}>
            <div style={ARROW_STYLE}>▶</div>
          </div>
          {props.from + ' ... ' + props.to}
        </div>
      );
    }
    var nodeProps = props.nodeProps;
    var limit = nodeProps.collectionLimit;
    var header = (
      <div style={style} onClick={this.handleClick}>
        <div style={ARROW_CONTAINER_STYLE}>
          <div style={assign({}, ARROW_STYLE, {
            transform: 'rotateZ(90deg)'
          })}>▶</div>
        </div>
        {props.from + ' ... ' + props.to}
      </div>
    );
    var count = props.to - props.from + 1;
    var children;
    if (limit >= 7 && count > limit) {
      // 超过 limit 的段分块渲染，避免一次创建数万节点
      var chunks = [];
      for (var start = props.from; start <= props.to; start += limit) {
        chunks.push({
          from: start,
          to: Math.min(start + limit - 1, props.to)
        });
      }
      children = chunks.map(function (chunk) {
        return (
          <RangeNode
            key={'range-' + chunk.from}
            nodeProps={nodeProps}
            from={chunk.from}
            to={chunk.to}
          />
        );
      });
    } else {
      var childProps = assign({}, nodeProps, { from: props.from, to: props.to });
      var collection = getCollection(
        childProps.type, childProps.value, childProps.sortObjectKeys,
        limit, props.from, props.to
      );
      children = renderEntries(collection.entries, childProps);
    }
    return (
      <div>
        {header}
        <div style={{ paddingLeft: '0.875em' }}>{children}</div>
      </div>
    );
  }
});

var JsonNode = React.createClass({
  getInitialState: function () {
    return { expanded: this.getExpanded(this.props) };
  },
  componentWillReceiveProps: function (nextProps) {
    var expanded = this.getExpanded(nextProps);
    if (expanded !== this.getExpanded(this.props)) {
      this.setState({ expanded: expanded });
    }
  },
  getExpanded: function (props) {
    var shouldExpand = props.shouldExpandNode;
    return !!(shouldExpand && !props.isCircular &&
      shouldExpand(props.keyPath, props.value, props.level));
  },
  shouldComponentUpdate: function (nextProps, nextState) {
    var props = this.props;
    return nextState.expanded !== this.state.expanded ||
      props.value !== nextProps.value ||
      props.type !== nextProps.type ||
      props.keyPath.join('/') !== nextProps.keyPath.join('/') ||
      props.shouldExpandNode !== nextProps.shouldExpandNode ||
      props.sortObjectKeys !== nextProps.sortObjectKeys ||
      props.collectionLimit !== nextProps.collectionLimit ||
      props.isCircular !== nextProps.isCircular;
  },
  handleClick: function () {
    if (this._expandable) {
      this.setState({ expanded: !this.state.expanded });
    }
  },
  render: function () {
    var props = this.props;
    var type = props.type;
    var value = props.value;
    var keyPath = props.keyPath;
    var keyPathJson = stringify(keyPath);

    if (props.nested) {
      var collection = getCollection(
        type, value, props.sortObjectKeys, props.collectionLimit,
        props.from || 0, props.to === undefined ? Infinity : props.to
      );
      var info = getItemInfo(type, collection.count);
      var expanded = this.state.expanded;
      var expandable = info.expandable;
      this._expandable = expandable;
      var children = expanded
        ? renderEntries(collection.entries, assign({}, props, {
          level: props.level + 1,
          circularCache: props.circularCache.concat(value)
        }))
        : null;
      return (
        <li style={{
          position: 'relative',
          paddingTop: '0.25em',
          marginLeft: keyPath.length > 1 ? '0.875em' : 0,
          paddingLeft: !expandable ? '1.125em' : 0
        }}>
          {expandable ? (
            <div style={ARROW_CONTAINER_STYLE} onClick={this.handleClick}>
              <div style={assign({}, ARROW_STYLE, {
                transform: expanded ? 'rotateZ(90deg)' : 'rotateZ(0deg)'
              })}>▶</div>
            </div>
          ) : null}
          <label
            style={assign({}, LABEL_STYLE, {
              userSelect: expandable ? 'inherit' : 'text',
              cursor: expandable ? 'pointer' : 'default'
            })}
            data-key-path={keyPathJson}
            onClick={this.handleClick}
          >
            {keyPath[0] + ':'}
          </label>
          <span
            style={{
              paddingLeft: '0.5em',
              cursor: 'default',
              color: expanded ? 'var(--c-j3)' : 'var(--c-jb)'
            }}
            onClick={this.handleClick}
          >
            <span style={ITEM_TYPE_STYLE}>{info.indicator}</span>
            {info.text}
          </span>
          <ul style={assign({}, CHILDREN_STYLE, { display: expanded ? 'block' : 'none' })}>
            {children}
          </ul>
        </li>
      );
    }

    var raw = formatValue(type, value);
    var text = typeof raw === 'string' && raw.length > 1024
      ? <ExpandCollapse text={raw} />
      : raw;
    return (
      <li style={{
        paddingTop: '0.25em',
        paddingRight: 0,
        marginLeft: '0.875em',
        userSelect: 'text',
        wordWrap: 'break-word',
        paddingLeft: keyPath.length > 1 ? '2.125em' : '1.25em',
        textIndent: '-0.5em',
        wordBreak: 'break-all'
      }}>
        <label style={assign({}, LABEL_STYLE, { margin: '0 0.5em 0 0' })} data-key-path={keyPathJson}>
          {keyPath[0] + ':'}
        </label>
        <span style={{ color: VALUE_COLORS[type] }}>
          {text}
        </span>
      </li>
    );
  }
});

function getCopyText(data) {
  if (data && typeof data === 'object' && !(data instanceof String)) {
    try {
      return stringify(data, null, '  ');
    } catch (e) {}
  }
  return data + '';
}

var JsonTree = React.createClass({
  getDefaultProps: function () {
    return {
      keyPath: ['root'],
      collectionLimit: COLLECTION_LIMIT
    };
  },
  shouldComponentUpdate: function (nextProps) {
    var props = this.props;
    return props.data !== nextProps.data ||
      props.keyPath.join('/') !== nextProps.keyPath.join('/') ||
      props.shouldExpandNode !== nextProps.shouldExpandNode ||
      props.sortObjectKeys !== nextProps.sortObjectKeys ||
      props.collectionLimit !== nextProps.collectionLimit;
  },
  onContextMenu: function (e) {
    var target = $(e.target);
    var label = target.closest('li').find('>label[data-key-path]:first');
    var keyPath = util.parseJSON(label.attr('data-key-path'));
    if (!Array.isArray(keyPath)) {
      return;
    }
    var props = this.props;
    var data = props.data;
    var keyPathLen = keyPath.length;
    var isRoot = keyPathLen === 1;
    var nodeData = data;
    if (data) {
      for (var i = keyPathLen - 2; i >= 0; i--) {
        nodeData = nodeData && nodeData[keyPath[i]];
      }
    }
    var selectedText = util.getSelectedText(e.clientX, e.clientY);
    var json = nodeData && (!isRoot || props.onSearch) &&
      (typeof nodeData === 'object' ? nodeData : util.parseJSON(nodeData));
    var menuList = [
      { name: 'Copy', copyText: selectedText, hide: !selectedText },
      { name: 'Copy Key', copyText: keyPath[0] },
      { name: 'Copy Value', copyText: getCopyText(nodeData) },
      { name: 'Copy Object', copyText: data ? stringify(data, null, 2) : '' },
      {
        name: 'Copy Key Path',
        copyText: util.getKeyPath(keyPath.slice().reverse().slice(1)),
        hide: isRoot
      },
      {
        name: 'Collapse Parent',
        hide: isRoot,
        onClick: function () {
          label.closest('li').parent().closest('li').find('div:first').click();
        }
      }
    ];
    if (props.expandAll) {
      menuList.push({ name: 'Expand All', onClick: props.expandAll });
    }
    if (props.collapseAll) {
      menuList.push({ name: 'Collapse All', onClick: props.collapseAll });
    }
    if (props.onSearch) {
      menuList.push({ name: 'Search Object', onClick: props.onSearch });
    }
    menuList.push({
      name: 'Inspect Value',
      hide: !json,
      onClick: json ? function () {
        util.showJSONDialog(json, [keyPath[0]]);
      } : null
    });

    var height = 90 + (isRoot ? 0 : 60) + (props.expandAll ? 30 : 0) +
      (props.collapseAll ? 30 : 0) + (props.onSearch ? 30 : 0) +
      (json ? 30 : 0) + (selectedText ? 30 : 0);
    if (!target.closest('label').length) {
      var copyValue = menuList[2];
      menuList[2] = menuList[1];
      menuList[1] = copyValue;
    }
    var ctxMenu = util.getMenuPosition(e, 110, height);
    ctxMenu.className = 'w-inspectors-ctx-menu';
    ctxMenu.list = menuList;
    this.refs.contextMenu.show(ctxMenu);
    e.preventDefault();
    e.stopPropagation();
  },
  render: function () {
    var props = this.props;
    var value = props.data;
    var type = getType(value);
    var shouldExpandNode = props.shouldExpandNode === undefined
      ? expandRootNode
      : props.shouldExpandNode;
    return (
      <ul className="w-json-tree" style={TREE_STYLE} onContextMenu={this.onContextMenu}>
        <JsonNode
          keyPath={props.keyPath}
          value={value}
          type={type}
          nested={isNestedType(type)}
          level={0}
          shouldExpandNode={shouldExpandNode}
          sortObjectKeys={props.sortObjectKeys}
          collectionLimit={props.collectionLimit}
          circularCache={[value]}
          isCircular={false}
        />
        <ContextMenu ref="contextMenu" />
      </ul>
    );
  }
});

module.exports = JsonTree;
