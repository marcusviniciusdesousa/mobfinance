const path = require('path');

const babelPresetExpo = require.resolve('babel-preset-expo', {
  paths: [__dirname, path.dirname(require.resolve('expo/package.json'))],
});

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      [
        babelPresetExpo,
        {
          jsxImportSource: 'nativewind',
          worklets: false,
          reanimated: false,
        },
      ],
      'nativewind/babel',
    ],
  };
};
