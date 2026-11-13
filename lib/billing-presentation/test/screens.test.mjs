// Render the real screen JSX with isolated API/native adapters: no auth, DB, payments or network.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import Module from "node:module";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = resolve(import.meta.dirname, "../../..");
const host = `import React from "react"; const Host=({children,title,subtitle,...props})=>React.createElement("div",{},title,subtitle,children);`;
const mocks = {
  "@tanstack/react-query": `export const useQuery=()=>({data:globalThis.__billingFixture.data,isLoading:false}); export const useMutation=()=>({}); export const useQueryClient=()=>({});`,
  "@/contexts/AuthContext": `export const useAuth=()=>({user:{role:globalThis.__billingFixture.role}});`,
  "@/hooks/useColors": `export const useColors=()=>({});`,
  "@/hooks/useApi": `export const apiFetch=()=>{throw Error("Network forbidden")};`,
  "@/components/BrandMark": `${host} export const BrandMark=Host;`,
  "@/components/ScreenHeading": `${host} export const ScreenHeading=Host;`,
  "@/components/AppAlert": `export const AppAlert={alert:()=>{throw Error("Unexpected action")}};`,
  "@/hooks/use-toast": `export const useToast=()=>({toast:()=>{}});`,
  "@/hooks/use-razorpay": `export const useRazorpay=()=>({openCheckout:()=>{throw Error("Payments forbidden")}});`,
  "@/lib/queryClient": `export const queryClient={};`,
  "react-native": `${host} export const ScrollView=Host,Text=Host,View=Host,Pressable=Host,ActivityIndicator=Host; export const Platform={OS:"web"}; export const StyleSheet={create:x=>x,hairlineWidth:1};`,
  "react-native-safe-area-context": `export const useSafeAreaInsets=()=>({top:0,bottom:0});`,
  "@expo/vector-icons": `${host} export const Feather=Host,Ionicons=Host;`,
  "expo-router": `export const router={}; export const useLocalSearchParams=()=>({id:"synthetic"});`,
  "expo-haptics": `export const impactAsync=()=>{},notificationAsync=()=>{}; export const NotificationFeedbackType={Error:"error"},ImpactFeedbackStyle={Medium:"medium"};`,
  "expo-web-browser": `export const openBrowserAsync=()=>{};`,
};
const uiExports = ["Card","CardContent","CardHeader","CardTitle","Badge","Input","Skeleton","Button","Checkbox","Select","SelectContent","SelectItem","SelectTrigger","SelectValue"];
const icons = ["IndianRupee","TrendingUp","Clock","CheckCircle","FileText","Calendar","AlertTriangle","CreditCard","Users","Building","Download","BarChart3","PieChart"];
const result = await build({
  stdin: { contents: `
    export {default as WebProvider} from "./artifacts/perfusion-web/src/pages/provider/billing.tsx";
    export {default as WebSeeker} from "./artifacts/perfusion-web/src/pages/user/billing.tsx";
    export {default as AdminAnalytics} from "./artifacts/perfusion-web/src/pages/admin/analytics.tsx";
    export {default as MobileBilling} from "./artifacts/perfusion-mobile/app/(tabs)/billing.tsx";
    export {default as MobileDetail} from "./artifacts/perfusion-mobile/app/booking/[id].tsx";
  `, resolveDir: root, loader: "tsx" },
  bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
  external: ["react","react/jsx-runtime"], loader: { ".css": "empty" },
  plugins: [{
    name: "isolated-billing-adapters",
    setup(builder) {
      builder.onResolve({filter: /.*/}, args => {
        if (mocks[args.path]) return {path: args.path, namespace: "fixture"};
        if (args.path.startsWith("@/components/ui/")) return {path: "ui", namespace: "fixture"};
        if (args.path === "lucide-react") return {path: "icons", namespace: "fixture"};
        // Keep the mobile model's real role predicate; its other imports are type-only.
        if (args.path === "@/lib/mobile-models") return {path: resolve(root,"artifacts/perfusion-mobile/lib/mobile-models.ts")};
      });
      builder.onLoad({filter: /.*/, namespace: "fixture"}, args => ({
        contents: args.path === "ui" ? `${host} export {${uiExports.map(x=>`Host as ${x}`).join(",")}};`
          : args.path === "icons" ? `${host} export {${icons.map(x=>`Host as ${x}`).join(",")}};` : mocks[args.path],
        loader: "js",
      }));
    },
  }],
});
const compiled = new Module(resolve(root,"billing-screens-fixture.cjs"));
compiled.filename = resolve(root,"billing-screens-fixture.cjs");
// The fixture renderer and bundled screens must resolve this package's same React instance.
compiled.paths = Module._nodeModulePaths(resolve(root,"lib/billing-presentation"));
compiled._compile(result.outputFiles[0].text, compiled.filename);
const screens = compiled.exports;
const booking = (values={}) => ({
  id: "synthetic", bookingType: "consultation", serviceName: "Fixture consultation", status: "completed",
  patientId: "synthetic-patient", patientName: "Synthetic patient", createdAt: "2026-10-01",
  amount: "1500.00", basePrice: "1000.00", amountPaid:"0", paymentStatus:"pending",
  consultationCategory: "first", billingCalculationStatus:"calculated", isFollowUp:false, ...values,
});
function render(name, role, data) {
  globalThis.__billingFixture={role,data};
  return renderToStaticMarkup(React.createElement(screens[name])).replace(/<!--.*?-->/g,"").replaceAll(",","");
}
for (const [category,charge,payout,label] of [["first","1500.00","1000.00","First"],["follow_up","1250.00","750.00","Follow-up"]]) {
  test(`rendered Web/Mobile role parity for ${category}`, () => {
    const record=booking({amount:charge,basePrice:payout,consultationCategory:category});
    const chargeText=Number(charge).toFixed(2);
    const payoutText=Number(payout).toFixed(2);
    for (const name of ["WebProvider","MobileBilling"]) {
      const html=render(name,"provider",[record]);
      assert.ok(html.includes(payoutText),name);
      assert.ok(!html.includes(chargeText),name);
      assert.ok(html.includes(label),name);
      assert.ok(!html.includes("Settled"),name);
    }
    for (const name of ["WebSeeker","MobileBilling"]) {
      const html=render(name,"care_seeker",[record]);
      assert.ok(html.includes(chargeText),name);
      assert.ok(!html.includes(`₹${payoutText}`),name);
      assert.ok(html.includes(label),name);
    }
    assert.ok(render("MobileDetail","provider",record).includes(payoutText));
    assert.ok(render("MobileDetail","care_seeker",record).includes(chargeText));
  });
}
test("rendered revised, pending, missing and zero entitlements agree across clients", () => {
  const records = [
    booking({id:"revised", amount:"1400", basePrice:"925.50", patientPricingSnapshot:{category:"first",customerCharge:"1500",consultantPayout:"1000"}}),
    booking({id:"missing",basePrice:null}),
    booking({id:"zero",basePrice:"0"}),
    booking({id:"pending",billingCalculationStatus:"pending",basePrice:"888"}),
  ];
  for (const name of ["WebProvider","MobileBilling"]) {
    const html=render(name,"provider",records);
    for (const text of ["925.50","Payout unavailable","₹0.00","Billing pending"]) assert.ok(html.includes(text),`${name}: ${text}`);
    for (const wrong of ["1500.00","1400.00","888.00","1000.00"]) assert.ok(!html.includes(wrong),`${name}: ${wrong}`);
  }
  assert.ok(render("MobileDetail","provider",records[1]).includes("Payout unavailable"));
});
test("rendered Web/Mobile totals agree and customer payment is not settlement", () => {
  const records=[booking({paymentStatus:"paid"}),booking({id:"followup",amount:"1250",basePrice:"750",consultationCategory:"follow_up"}),booking({id:"missing",basePrice:null})];
  assert.ok(render("WebProvider","provider",records).includes("₹1750.00"));
  assert.ok(render("MobileBilling","provider",records).includes("₹1750"));
  assert.ok(render("WebProvider","provider",records).includes("Customer paid"));
  assert.ok(!render("MobileBilling","provider",records).includes(">Paid<"));
});

test("Admin shows known entitlement totals and does not invent margin for unknown payouts", () => {
  const html=render("AdminAnalytics","admin",{
    summary:{grossRevenue:3000,providerPayout:1000,netRevenue:500,totalPaid:0,totalOutstanding:3000,unavailablePayoutCount:1},
    byServiceType:{consultation:{count:2,revenue:3000,margin:500}},
    byProvider:[{name:"Synthetic provider",count:2,revenue:3000,payout:1000,unavailablePayoutCount:1}],
    bySeeker:[],overdueCount:0,totalBookings:2,
  });
  assert.ok(html.includes("1 unavailable; excluded"));
  assert.ok(html.includes("Unavailable"));
  assert.ok(!html.includes("₹2000.00"));
});

test("source guards keep card/API payout mapping and Seeker payment requests role-correct", () => {
  const read=path=>readFileSync(resolve(root,path),"utf8");
  const cards=read("artifacts/perfusion-web/src/pages/provider/bookings.tsx");
  assert.match(cards,/booking\.bookingType === "consultation" \? billingAmountText\(booking, true\)/);
  const routes=read("artifacts/api-server/src/routes/routes.ts");
  assert.match(routes,/const providerPayout = .*providerEntitlement\(b\)/);
  assert.match(routes,/byProvider\[key\]\.payout \+= providerEntitlement\(b\)/);
  const seeker=read("artifacts/perfusion-web/src/pages/user/billing.tsx");
  assert.match(seeker,/parseFloat\(invoice\.amount \|\| "0"\) - parseFloat\(invoice\.amountPaid/);
  assert.match(seeker,/amount: selectedTotal/);
  assert.doesNotMatch(seeker,/providerEntitlement|basePrice/);
});
