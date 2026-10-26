const fs = require("node:fs");
const path = require("node:path");

const exifrEntry = fs.realpathSync(require.resolve("exifr"));
const exifrVersion = require("exifr/package.json").version;
const expectedLoaderSource =
  "function h(e,t=l){if(s)try{return\"function\"==typeof require?" +
  "Promise.resolve(t(require(e))):import(/* webpackIgnore: true */ e).then(t)}" +
  "catch(t){console.warn(`Couldn't load ${e}`)}}";
const expectedOrientationSource = String.raw`if(e.rotateCanvas=!0,e.rotateCss=!0,"object"==typeof navigator){let t=navigator.userAgent;if(t.includes("iPad")||t.includes("iPhone")){let i=t.match(/OS (\d+)_(\d+)/);if(i){let[,t,n]=i,s=Number(t)+.1*Number(n);e.rotateCanvas=s<13.4,e.rotateCss=!1}}else if(t.includes("OS X 10")){let[,i]=t.match(/OS X 10[_.](\d+)/);e.rotateCanvas=e.rotateCss=Number(i)<15}if(t.includes("Chrome/")){let[,i]=t.match(/Chrome\/(\d+)/);e.rotateCanvas=e.rotateCss=Number(i)<81}else if(t.includes("Firefox/")){let[,i]=t.match(/Firefox\/(\d+)/);e.rotateCanvas=e.rotateCss=Number(i)<77}}`;

module.exports = function exifrAndroidCompatibility({ types: t, template }) {
  const expectedLoader = template.statement.ast(expectedLoaderSource);
  const expectedOrientation = template.statement.ast(expectedOrientationSource);

  return {
    name: "perfusion-exifr-android-compatibility",
    visitor: {
      Program(programPath, state) {
        const filename = state.filename;
        if (
          !["android", "ios"].includes(state.file.opts.caller?.platform) ||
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

        const orientations = [];
        programPath.traverse({
          IfStatement(orientationPath) {
            if (t.isNodesEquivalent(orientationPath.node, expectedOrientation)) {
              orientations.push(orientationPath);
            }
          },
        });
        if (orientations.length !== 1) {
          fail(`Expected exactly one verified orientation initialization block; found ${orientations.length}.`);
        }

        // Preserve the default assignments and the entire browser-detection body.
        // React Native supplies navigator without guaranteeing a userAgent string.
        const orientation = orientations[0].node;
        orientation.test = t.sequenceExpression([
          ...orientation.test.expressions.slice(0, -1),
          template.expression.ast(
            'typeof navigator === "object" && navigator !== null && typeof navigator.userAgent === "string"',
          ),
        ]);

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
