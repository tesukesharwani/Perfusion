import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import test from "node:test";
import React from "react";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = new URL("../", import.meta.url);
const conflict = "This installation is linked to another Seeker account. Sign in to that account and unlink it first, or contact support.";

// Compile the actual components, substituting only platform/services. No real account mutations.
function fixture({ source, devices = [] } = {}) {
  const calls = { urls: [], alerts: [], routes: [], creates: [], updates: [], deletes: [] };
  let dialerFailure = false;
  let mutationFailure = null;
  let stateIndex = 0;
  const state = [];
  const native = {
    Text: "Text", View: "View", Pressable: "Pressable", TextInput: "TextInput",
    ActivityIndicator: "ActivityIndicator", Platform: { OS: "ios" },
    StyleSheet: { create: value => value, hairlineWidth: 1 },
    Linking: { openURL: async url => {
      calls.urls.push(url);
      if (dialerFailure) throw new Error("No phone app");
    } },
  };
  const auth = {
    user: { id: "fixture-seeker", role: "care_seeker", approvalStatus: "approved", needsProfile: false },
    callbackDevices: devices, callbackDevicesLoading: false, callbackDevicesError: null,
    refreshCallbackDevices: async () => {},
    createCallbackDevice: async input => {
      calls.creates.push(input);
      if (mutationFailure) throw new Error(mutationFailure);
      return { ...input, id: "new-device" };
    },
    updateCallbackDevice: async (id, input) => {
      calls.updates.push([id, input]);
      if (mutationFailure) throw new Error(mutationFailure);
      return { ...devices.find(d => d.id === id), ...input };
    },
    deleteCallbackDevice: async id => { calls.deletes.push(id); },
    logout: async () => {},
    login: async () => { throw new Error("Not used"); },
    loginWithGoogle: async () => { throw new Error("Not used"); },
  };
  const colors = { primary: "coral", destructive: "red", mutedForeground: "gray" };
  const mocks = {
    react: { ...React, useCallback: callback => callback, useState: initial => {
      const index = stateIndex++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    } },
    "react-native": native,
    "@expo/vector-icons": { Feather: "Icon", Ionicons: "Icon" },
    "@tanstack/react-query": { useQuery: () => ({ data: "fixture-installation", isSuccess: true }) },
    "expo-router": {
      router: { push: path => calls.routes.push(path), replace: path => calls.routes.push(path) },
      Redirect: "Redirect", useFocusEffect: () => {}, useLocalSearchParams: () => ({ source }),
    },
    "expo-haptics": { notificationAsync: async () => {}, NotificationFeedbackType: {} },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "@/components/AppAlert": { AppAlert: { alert: (...args) => calls.alerts.push(args) } },
    "@/contexts/AuthContext": { useAuth: () => auth },
    "@/hooks/useColors": { useColors: () => colors },
    "@/components/BrandMark": { BrandMark: "BrandMark" },
    "@/components/KeyboardAwareScrollViewCompat": { KeyboardAwareScrollViewCompat: "ScrollView" },
    "@/lib/push-device": { getPushDeviceId: async () => "fixture-installation" },
    "@/lib/ios-login-diagnostics": { loginDiagnostic() {}, recordNavigationRequest() {} },
  };
  const cache = {};
  function load(path) {
    if (cache[path]) return cache[path];
    const filename = fileURLToPath(new URL(path, root));
    const js = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
      fileName: filename,
    }).outputText;
    const module = { exports: {} };
    vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename })(
      name => {
        if (name in mocks) return mocks[name];
        if (name.startsWith("@/")) {
          const local = name.slice(2);
          return load(local + (local.startsWith("components/") ? ".tsx" : ".ts"));
        }
        return require(name);
      }, module, module.exports,
    );
    return cache[path] = module.exports;
  }
  function expand(node) {
    if (!node || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === "function") return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props.children) } };
  }
  return {
    calls, load, colors,
    render(path) { stateIndex = 0; return expand(React.createElement(load(path).default)); },
    failDialer() { dialerFailure = true; },
    failMutation(message) { mutationFailure = message; },
  };
}

function nodes(tree) {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props.children)];
}
const byId = (tree, id) => nodes(tree).find(node => node.props.testID === id);
function text(tree) {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree !== "object") return String(tree);
  return Array.isArray(tree) ? tree.map(text).join("") : text(tree.props.children);
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const device = { id: "fixture-device", staffName: "Fixture Staff", deviceName: "Fixture phone", phoneNumber: "1234567890", installationId: "fixture-installation", isActive: true };

test("only the exact conflict phrase is interactive, preserving text, punctuation and inherited typography", async () => {
  const f = fixture();
  const { CallbackDeviceError } = f.load("components/CallbackDeviceError.tsx");
  const error = CallbackDeviceError({ message: conflict, color: "red" });
  assert.equal(text(error), conflict);
  assert.deepEqual(error.props.style, { color: "red" });
  assert.equal(error.props.accessibilityRole, "alert");
  assert.equal(error.props.onPress, undefined);
  const links = nodes(error).filter(node => node.props.onPress);
  assert.equal(links.length, 1);
  assert.equal(text(links[0]), "contact support");
  assert.equal(links[0].props.accessibilityRole, "link");
  assert.equal(links[0].props.style, undefined);
  links[0].props.onPress();
  await settle();
  assert.deepEqual(f.calls.urls, ["tel:9244893295"]);
});

test("unrelated errors remain plain unchanged text, even if they mention support", () => {
  const f = fixture();
  const { CallbackDeviceError } = f.load("components/CallbackDeviceError.tsx");
  for (const message of [
    "Enter a valid phone number.",
    "This installation is already registered. Refresh the device list and try again.",
    "A different error: contact support.",
    conflict + " ",
  ]) {
    const error = CallbackDeviceError({ message, color: "red" });
    assert.equal(text(error), message);
    assert.equal(nodes(error).filter(node => node.props.onPress).length, 0);
  }
});

test("sign-in contact is directly below Privacy Policy with identical secondary typography and safe dialer failure", async () => {
  const f = fixture();
  const screen = f.render("app/login.tsx");
  const privacy = byId(screen, "privacy-policy-link");
  const contact = byId(screen, "login-contact-us-link");
  const group = nodes(screen).find(node => Array.isArray(node.props.children) && node.props.children.includes(privacy));
  assert.equal(group.props.children[group.props.children.indexOf(privacy) + 1], contact);
  assert.deepEqual(contact.props.children.props.style, privacy.props.children.props.style);
  assert.equal(text(contact), "Contact Us");
  assert.equal(contact.props.accessibilityRole, "link");
  privacy.props.onPress();
  assert.deepEqual(f.calls.routes, ["/privacy-policy"]);
  assert.equal(screen.type, "ScrollView");
  assert.equal(contact.props.style.height, undefined);
  assert.equal(contact.props.children.props.allowFontScaling, undefined);
  contact.props.onPress();
  await settle();
  f.failDialer();
  contact.props.onPress();
  await settle();
  assert.deepEqual(f.calls.urls, ["tel:9244893295", "tel:9244893295"]);
  assert.deepEqual(f.calls.alerts, [["Unable to open link", "Your device couldn't open the phone app."]]);
});

for (const hidden of [false, true]) {
  test(`callback conflict links work with the form ${hidden ? "hidden" : "visible"} without changing mutation behavior`, async () => {
    const f = fixture({ source: hidden ? "profile" : undefined, devices: hidden ? [device] : [] });
    const render = () => f.render("app/callback-device.tsx");
    let screen = render();
    f.failMutation(conflict);
    if (hidden) {
      assert.equal(byId(screen, "save-callback-device"), undefined);
      byId(screen, "link-callback-device-fixture-device").props.onPress();
    } else {
      byId(screen, "save-callback-device").props.onPress();
      await settle();
      screen = render();
      assert.ok(text(screen).includes("Enter your name (up to 100 characters)."));
      assert.equal(byId(screen, "callback-contact-support-link"), undefined);
      byId(screen, "callback-staff-name").props.onChangeText("Fixture Staff");
      byId(screen, "callback-device-name").props.onChangeText("Fixture phone");
      byId(screen, "callback-phone-number").props.onChangeText("1234567890");
      screen = render();
      byId(screen, "save-callback-device").props.onPress();
    }
    await settle();
    screen = render();
    const link = byId(screen, "callback-contact-support-link");
    assert.ok(link);
    assert.equal(nodes(screen).filter(node => node.props.accessibilityRole === "alert").map(text).join(""), conflict);
    assert.deepEqual(f.calls.routes, []);
    link.props.onPress();
    await settle();
    f.failDialer();
    link.props.onPress();
    await settle();
    assert.deepEqual(f.calls.urls, ["tel:9244893295", "tel:9244893295"]);
    assert.equal(f.calls.alerts[0][0], "Unable to open link");
    assert.deepEqual(f.calls.deletes, []);
    if (hidden) assert.deepEqual(f.calls.updates, [[device.id, { installationId: null }]]);
    else assert.deepEqual(f.calls.creates, [{
      staffName: "Fixture Staff", deviceName: "Fixture phone", phoneNumber: "1234567890", installationId: "fixture-installation",
    }]);
  });
}

test("successful callback setup still saves and navigates normally", async () => {
  const f = fixture();
  let screen = f.render("app/callback-device.tsx");
  for (const [id, value] of [["callback-staff-name", "Fixture Staff"], ["callback-device-name", "Fixture phone"], ["callback-phone-number", "1234567890"]]) {
    byId(screen, id).props.onChangeText(value);
  }
  screen = f.render("app/callback-device.tsx");
  byId(screen, "save-callback-device").props.onPress();
  await settle();
  assert.deepEqual(f.calls.routes, ["/(tabs)"]);
  assert.deepEqual(f.calls.urls, []);
});

test("selecting a directory device still links this installation and continues", async () => {
  const f = fixture({ devices: [{ ...device, installationId: null }] });
  const screen = f.render("app/callback-device.tsx");
  byId(screen, "use-callback-device-fixture-device").props.onPress();
  await settle();
  assert.deepEqual(f.calls.updates, [[device.id, { installationId: "fixture-installation" }]]);
  assert.deepEqual(f.calls.routes, ["/(tabs)"]);
  assert.deepEqual(f.calls.urls, []);
});

test("profile editing, validation, cancellation and confirmed removal retain their handlers", async () => {
  const f = fixture({ source: "profile", devices: [device] });
  const render = () => f.render("app/callback-device.tsx");
  let screen = render();
  byId(screen, "edit-callback-device-fixture-device").props.onPress();
  screen = render();
  assert.equal(byId(screen, "callback-staff-name").props.value, device.staffName);
  assert.equal(byId(screen, "callback-phone-number").props.value, device.phoneNumber);
  byId(screen, "callback-phone-number").props.onChangeText("12");
  screen = render();
  byId(screen, "save-callback-device").props.onPress();
  await settle();
  screen = render();
  assert.ok(text(screen).includes("Enter a valid phone number."));
  assert.deepEqual(f.calls.updates, []);
  assert.equal(byId(screen, "callback-contact-support-link"), undefined);
  byId(screen, "callback-phone-number").props.onChangeText(device.phoneNumber);
  screen = render();
  byId(screen, "save-callback-device").props.onPress();
  await settle();
  assert.deepEqual(f.calls.updates, [[device.id, {
    staffName: device.staffName, deviceName: device.deviceName, phoneNumber: device.phoneNumber,
  }]]);
  screen = render();
  assert.equal(byId(screen, "save-callback-device"), undefined);
  byId(screen, "edit-callback-device-fixture-device").props.onPress();
  screen = render();
  nodes(screen).find(node => node.type === "Pressable" && text(node) === "Cancel editing").props.onPress();
  screen = render();
  assert.equal(byId(screen, "save-callback-device"), undefined);
  byId(screen, "remove-callback-device-fixture-device").props.onPress();
  assert.deepEqual(f.calls.deletes, []);
  f.calls.alerts[0][2].find(button => button.text === "Remove").onPress();
  await settle();
  assert.deepEqual(f.calls.deletes, [device.id]);
  assert.deepEqual(f.calls.urls, []);
});
