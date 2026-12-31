var webpack = require('webpack');
var path = require('path');

module.exports = {
  entry: {
    index: path.join(__dirname, './js/index'),
    decode: path.join(__dirname, './js/decode')
  },
  output: {
    path: path.join(__dirname, '../js'),
    filename: '[name].js'
  },
  resolve: {
    alias: {
      jquery: path.join(__dirname, '../../../../node_modules/jquery/dist/jquery.slim.js')
    }
  },
  module: {
    loaders: [
      {
        test: /\.js$/,
        exclude: /node_modules[\\/](?!json5[\\/]lib[\\/])/,
        loader: 'babel-loader'
      },
      {
        test: /(?:bootstrap|theme\/ambiance)\.css$/,
        loader:
          'style-loader!css-loader!' + path.join(__dirname, './css-trim-loader.js')
      },
      {
        test: /\.css$/,
        exclude: /(?:bootstrap|theme\/ambiance)\.css$/,
        loader: 'style-loader!css-loader'
      },
      {
        test: /\.(png|woff|woff2|eot|ttf|svg)$/,
        loader: 'url-loader?limit=1000000'
      }
    ]
  },
  plugins: [
    new webpack.DefinePlugin({
      'process.env': {
        NODE_ENV: '"production"'
      }
    }),
    new webpack.NormalModuleReplacementPlugin(
      /react-virtualized\/dist\/commonjs\/utils\/animationFrame\.js$/,
      path.join(__dirname, './js/rv-animation-frame.js')
    ),
    new webpack.optimize.UglifyJsPlugin({
      compress: {
        warnings: false
      }
    })
  ]
};
