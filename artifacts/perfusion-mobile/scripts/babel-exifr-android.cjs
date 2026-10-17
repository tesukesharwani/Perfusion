const fs = require("node:fs");
const path = require("node:path");

const exifrEntry = fs.realpathSync(require.resolve("exifr"));
const exifrVersion = require("exifr/package.json").version;
const expectedLoaderSource =
  "function h(e,t=l){if(s)try{return\"function\"==typeof require?" +
  "Promise.resolve(t(require(e))):import(/* webpackIgnore: true */ e).then(t)}" +
  "catch(t){console.warn(`Couldn't load ${e}`)}}";

module.exports = function exifrAndroidCompatibility({ types: t, template }) {
  const expectedLoader = template.statement.ast(expectedLoaderSource);

  return {
    name: "perfusion-exifr-android-compatibility",
    visitor: {
      Program(programPath, state) {
        const filename = state.filename;
        if (
          state.file.opts.caller?.platform !== "android" ||
          !filename ||
          path.basename(filename) !== path.basename(exifrEntry) ||
          fs.realpathSync(filename) !== exifrEntry
        ) {
          return;
        }

        const fail = (reason) => {
          throw programPath.buildCodeFrameError(
            `[Perfusion exifr Android] ${reason} ` +
              "The verified exifr loader changed; revalidate compatibility instead of broadening the transform.",
          );
        };

        if (exifrVersion !== "7.1.3" || path.basename(exifrEntry) !== "full.umd.js") {
          fail("Expected exifr@7.1.3's default full.umd.js entry.");
        }

        const imports = [];
        programPath.traverse({
          CallExpression(importPath) {
            if (t.isImport(importPath.node.callee)) imports.push(importPath);
          },
        });

        if (imports.length !== 1) {
          fail(`Expected exactly one optional Node.js dynamic import; found ${imports.length}.`);
        }

        const importPath = imports[0];
        const loader = importPath.getFunctionParent();
        if (!loader || !t.isNodesEquivalent(loader.node, expectedLoader)) {
          fail("The optional Node.js loader does not match the verified source pattern.");
        }

        // Keep the modern full parser; only lower its Node-only import fallback.
        importPath.replaceWith(
          t.callExpression(
            t.memberExpression(
              t.callExpression(t.memberExpression(t.identifier("Promise"), t.identifier("resolve")), []),
              t.identifier("then"),
            ),
            [t.arrowFunctionExpression([], t.callExpression(t.identifier("require"), [t.identifier("e")]))],
          ),
        );
      },
    },
  };
};
