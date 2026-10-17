module.exports = function (api) {
  api.cache(true);
  return {
    presets: [["expo/internal/babel-preset", { unstable_transformImportMeta: true }]],
    plugins: [require.resolve("./scripts/babel-exifr-android.cjs")],
  };
};
