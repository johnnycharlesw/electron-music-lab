/**
 * Modern webpack 5 builds for the legacy Chrome Music Lab tools.
 *
 * Toolchains are installed once at the repo root instead of inside every tool
 * folder. Each tool's own third_party/ and style/ directories are still used
 * for its source assets; only the build dependencies are shared.
 */
const path = require('node:path');
const webpack = require('webpack');

function configFor(tool, rootPath) {
  const toolPath = path.join(rootPath, tool.folder);
  const entryName = tool.webpackEntry || 'Main';

  return {
    mode: 'production',
    context: toolPath,
    entry: {
      [entryName]: path.join(toolPath, 'app', 'Main'),
    },
    output: {
      path: path.join(toolPath, 'build'),
      filename: '[name].js',
      chunkFilename: '[id].js',
    },
    resolve: {
      // The first entry replaces webpack 1's `resolve.root`: legacy source uses
      // root-relative requests such as require("style/main.scss") and
      // require("midi/preludeInC.json").
      modules: [
        toolPath,
        path.join(toolPath, 'node_modules'),
        path.join(rootPath, 'node_modules'),
        path.join(toolPath, 'style'),
        path.join(toolPath, 'third_party', 'Tone.js'),
        path.join(toolPath, 'app'),
        path.join(toolPath, 'third_party'),
      ],
      extensions: ['.js', '.json', '.scss'],
    },
    module: {
      rules: [
        {
          test: /\.scss$/,
          use: ['style-loader', 'css-loader', 'sass-loader'],
        },
        {
          test: /\.(png|gif|jpe?g)$/i,
          type: 'asset/inline',
        },
        {
          // Small bundled samples (such as Song Maker's marimba note) are
          // embedded as data URLs so they also work from file:// windows.
          test: /\.(wav|mp3|ogg|m4a|flac)$/i,
          type: 'asset/inline',
        },
        {
          test: /\.(ttf|eot|svg|woff2?)(\?.*)?$/i,
          type: 'asset/resource',
          generator: { filename: 'images/font/[hash][ext]' },
        },
      ],
    },
    plugins: [
      new webpack.DefinePlugin({
        'process.env.NODE_ENV': JSON.stringify('production'),
      }),
    ],
    devtool: false,
    performance: { hints: false },
  };
}

function buildWebpackTool(tool, rootPath) {
  return new Promise((resolve, reject) => {
    webpack(configFor(tool, rootPath), (error, stats) => {
      if (error) {
        reject(error);
        return;
      }
      if (stats.hasErrors()) {
        reject(new Error(stats.toString({ all: false, errors: true })));
        return;
      }
      resolve();
    });
  });
}

module.exports = { buildWebpackTool };
