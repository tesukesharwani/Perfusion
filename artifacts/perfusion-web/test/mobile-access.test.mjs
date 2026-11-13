import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const user = (id, role, firstMobileAccessAt) => ({
  id, role, firstMobileAccessAt, email: `${id}@example.invalid`,
  firstName: id, lastName: "Fixture", isActive: true, createdAt: "2026-11-01T00:00:00Z",
});
const fixtures = [
  { ...user("recorded", "care_seeker", "2026-11-12T06:00:00Z"),
    legacyMobileAccessAt: "2026-11-12T06:00:00Z", firstAndroidAccessAt: "2026-11-13T06:00:00Z",
    firstIosAccessAt: "2026-11-14T06:00:00Z", latestAccessAt: "2026-11-15T06:00:00Z", latestAccessSource: "web" },
  user("unknown", "care_seeker", null),
  { ...user("provider", "provider", "2026-11-12T07:00:00Z"), firstIosAccessAt: "2026-11-12T07:00:00Z",
    latestAccessAt: "2026-11-12T08:00:00Z", latestAccessSource: "ios" },
  { ...user("admin", "admin", null), latestAccessAt: "2026-11-12T09:00:00Z", latestAccessSource: "web" },
];
const primitives = `
  import React from "react";
  const node = ({children, ...props}) => React.createElement("div", {
    "data-testid": props["data-testid"], "aria-label": props["aria-label"]
  }, children);
  export {
    node as Card, node as CardContent, node as CardDescription, node as CardHeader, node as CardTitle,
    node as Button, node as Badge, node as Input, node as PhoneInput, node as Textarea,
    node as Avatar, node as AvatarFallback, node as AvatarImage,
    node as Dialog, node as DialogContent, node as DialogDescription, node as DialogHeader, node as DialogTitle,
    node as Form, node as FormControl, node as FormField, node as FormItem, node as FormLabel, node as FormMessage,
    node as Table, node as TableBody, node as TableCell, node as TableHead, node as TableHeader, node as TableRow,
    node as Select, node as SelectContent, node as SelectItem, node as SelectTrigger, node as SelectValue,
    node as Users, node as Shield, node as Building, node as User, node as Loader2, node as Edit2,
    node as Camera, node as Upload, node as FileText, node as Search,
    node as ImageCropDialog, node as AdminAccountDeletionPanel
  };
`;
const stubs = {
  "@tanstack/react-query": `
    export const useQuery = () => ({data: ${JSON.stringify(fixtures)}, isLoading: false});
    export const useMutation = () => ({mutate() {}, isPending:false});
    export const useQueryClient = () => ({});
  `,
  "react-hook-form": `export const useForm = () => ({handleSubmit: () => () => {}});`,
  "@hookform/resolvers/zod": `export const zodResolver = () => () => {};`,
  "@/hooks/use-toast": `export const useToast = () => ({toast() {}});`,
  "@/lib/queryClient": `export const apiRequest = async () => {};`,
  "@workspace/api-client-react": `
    export const getGetPatientRegistryContextQueryKey = () => [];
    export const useSetHospitalPatientCity = () => ({mutate() {}, isPending:false});
  `,
};
const output = await build({
  entryPoints: [fileURLToPath(new URL("../src/pages/admin/users.tsx", import.meta.url))],
  bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
  external: ["react", "react/jsx-runtime", "react-dom/server"],
  plugins: [{
    name: "synthetic-admin-io",
    setup(b) {
      b.onResolve({filter: /.*/}, args => {
        if (args.path in stubs) return {path: args.path, namespace: "fixture"};
        if (args.path.startsWith("@/components/") || args.path === "lucide-react") return {path: "primitives", namespace: "fixture"};
      });
      b.onLoad({filter: /.*/, namespace: "fixture"}, args => ({contents: args.path === "primitives" ? primitives : stubs[args.path], loader: "js"}));
    },
  }],
});
const module = {exports:{}};
new Function("require", "module", "exports", output.outputFiles[0].text)(require, module, module.exports);

test("Admin User Management renders all evidence states, IST time, explanation and existing controls", () => {
  const html = renderToStaticMarkup(React.createElement(module.exports.default));
  assert.match(html, /Joined/);
  assert.match(html, /First recorded mobile access/);
  assert.match(html, /Latest recorded access/);
  assert.match(html, /12 Nov 2026, 11:30:00/);
  assert.match(html, /IST \(UTC\+05:30\)/);
  assert.match(html, /Not recorded/);
  assert.doesNotMatch(html, /Not applicable/);
  assert.match(html, /Platform unknown \(legacy\)/);
  assert.match(html, /Android/);
  assert.match(html, /iOS/);
  assert.match(html, />Web</);
  assert.match(html, /01 Nov 2026, 05:30:00/);
  const provider = html.slice(html.indexOf('data-testid="mobile-access-provider"'), html.indexOf('data-testid="latest-access-provider"'));
  assert.match(provider, /iOS/);
  assert.doesNotMatch(provider, /Android|unknown/);
  assert.match(html, /not historical first login/);
  assert.match(html, /proof of Dashboard entry/);
  assert.match(html, /input-admin-user-search/);
  assert.match(html, /select-admin-user-role-filter/);
  for (const id of ["recorded", "unknown", "provider", "admin"]) {
    assert.match(html, new RegExp(`select-role-${id}`));
    assert.match(html, new RegExp(`button-edit-profile-${id}`));
    assert.match(html, new RegExp(`button-toggle-active-${id}`));
  }
});
