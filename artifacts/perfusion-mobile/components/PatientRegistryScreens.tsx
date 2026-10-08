import { Feather } from "@expo/vector-icons";
import { getGetHospitalPatientQueryKey, getGetPatientRegistryContextQueryKey, getListHospitalPatientConsultationsQueryKey, getListHospitalPatientDirectoryQueryKey, useGetHospitalPatient, useGetPatientRegistryContext, useListHospitalPatientConsultations, useListHospitalPatientDirectory } from "@workspace/api-client-react";
import type { RegistryPatient } from "@workspace/api-client-react";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/contexts/AuthContext";
import { useColors } from "@/hooks/useColors";

const fresh = { staleTime: 20_000, refetchOnMount: "always" as const, refetchOnWindowFocus: true, gcTime: 60_000 };
const sexLabel = (sex: string) => sex.charAt(0).toUpperCase() + sex.slice(1);
const dateLabel = (value: string | null) => {
  if (!value) return "Booking date not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

function StateBox({ title, detail, retry }: { title: string; detail: string; retry?: () => void }) {
  const c = useColors();
  return <View style={[styles.stateBox, { backgroundColor: c.card, borderColor: c.border }]} testID="patients-state">
    <Feather name="alert-circle" size={25} color={c.primary} />
    <Text style={[styles.stateTitle, { color: c.foreground }]}>{title}</Text>
    <Text style={[styles.stateDetail, { color: c.mutedForeground }]}>{detail}</Text>
    {retry && <Pressable onPress={retry} accessibilityRole="button" style={[styles.retry, { borderColor: c.border }]}><Text style={{ color: c.primary, fontFamily: "Inter_600SemiBold" }}>Try again</Text></Pressable>}
  </View>;
}

function failureCopy(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/403|denied|forbidden/i.test(message)) return { title: "Access not available", detail: "This hospital’s patient directory is not available to your account." };
  if (/404|not found/i.test(message)) return { title: "Patient not found", detail: "This record may not belong to your hospital." };
  return { title: "Could not load patient records", detail: message || "Please retry." };
}

export function PatientRegistryScreen({ patientId }: { patientId?: string }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const accountId = user?.role === "care_seeker" ? user.id : "";
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const [cursorOwner, setCursorOwner] = useState("");
  const pageIdentity = `${accountId}|${query}|${patientId || ""}`;
  const activeCursors = cursorOwner === pageIdentity ? cursors : [undefined];
  const cursor = activeCursors[activeCursors.length - 1];
  useEffect(() => {
    const timer = setTimeout(() => {
      setCursors([undefined]);
      setQuery(search.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [search]);
  const goPreviousPage = () => {
    setCursorOwner(pageIdentity);
    setCursors(activeCursors.slice(0, -1));
  };
  const goNextPage = (nextCursor: string) => {
    setCursorOwner(pageIdentity);
    setCursors([...activeCursors, nextCursor]);
  };
  const context = useGetPatientRegistryContext(undefined, {
    query: { enabled: !!accountId, queryKey: getGetPatientRegistryContextQueryKey({ hospitalAccountId: accountId }), ...fresh },
  });
  const ready = !!accountId && context.data?.enabled === true && context.data?.ready === true;
  const dParams = { hospitalAccountId: accountId || undefined, q: query || undefined, cursor };
  const directory = useListHospitalPatientDirectory(dParams, {
    query: {
      enabled: ready && !patientId,
      queryKey: getListHospitalPatientDirectoryQueryKey(dParams),
      ...fresh,
      placeholderData: (previous, previousQuery) => {
        const prior = previousQuery?.queryKey[1] as typeof dParams | undefined;
        return prior?.hospitalAccountId === dParams.hospitalAccountId && prior?.q === dParams.q ? previous : undefined;
      },
    },
  });
  const pParams = { hospitalAccountId: accountId || undefined };
  const patient = useGetHospitalPatient(patientId || "", pParams, {
    query: { enabled: ready && !!patientId, queryKey: getGetHospitalPatientQueryKey(patientId || "", pParams), ...fresh },
  });
  const hParams = { hospitalAccountId: accountId || undefined, cursor };
  const history = useListHospitalPatientConsultations(patientId || "", hParams, {
    query: {
      enabled: ready && !!patientId,
      queryKey: getListHospitalPatientConsultationsQueryKey(patientId || "", hParams),
      ...fresh,
      placeholderData: (previous, previousQuery) => {
        const prior = previousQuery?.queryKey[1] as typeof hParams | undefined;
        return previousQuery?.queryKey[0] === `/api/patients/${patientId}/consultations` && prior?.hospitalAccountId === hParams.hospitalAccountId ? previous : undefined;
      },
    },
  });
  const profile: RegistryPatient | undefined = patient.data;
  const rows = directory.data?.patients || [];
  const goBack = () => router.replace("/patients");
  const retry = () => {
    if (!accountId) return;
    void context.refetch();
    if (patientId) { void patient.refetch(); void history.refetch(); }
    else void directory.refetch();
  };

  return <View style={[styles.page, { backgroundColor: c.background, paddingTop: Platform.OS === "web" ? Math.max(insets.top, 67) : insets.top, paddingBottom: Platform.OS === "web" ? 34 : 10 }]} testID="patients-screen">
    <View style={styles.header}>
      <Pressable onPress={patientId ? goBack : () => router.back()} accessibilityRole="button" accessibilityLabel={patientId ? "Back to patient directory" : "Back"} style={[styles.back, { backgroundColor: c.card, borderColor: c.border }]}><Feather name="arrow-left" size={19} color={c.foreground} /></Pressable>
      <View style={{ flex: 1 }}><Text style={[styles.eyebrow, { color: c.primary }]}>HOSPITAL REGISTRY</Text><Text style={[styles.heading, { color: c.foreground }]}>{patientId ? "Patient history" : "Patients"}</Text></View>
      <Pressable onPress={retry} accessibilityRole="button" accessibilityLabel="Refresh patient records" style={[styles.back, { backgroundColor: c.card, borderColor: c.border }]}><Feather name="refresh-cw" size={17} color={c.primary} /></Pressable>
    </View>
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: Math.max(insets.bottom, Platform.OS === "web" ? 34 : 22) + 22, gap: 12 }}
      refreshControl={<RefreshControl refreshing={context.isRefetching || (patientId ? patient.isRefetching || history.isRefetching : directory.isRefetching)} onRefresh={retry} tintColor={c.primary} />}
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.intro, { color: c.mutedForeground }]}>Records connected to consultations booked through Perfusion.</Text>
      {context.isLoading ? <View style={[styles.stateBox, { backgroundColor: c.card, borderColor: c.border }]}><Text style={{ color: c.mutedForeground }}>Checking hospital registry…</Text></View>
        : context.isError ? <StateBox title={failureCopy(context.error).title} detail="No patient records were requested. Retry to check registry status." retry={retry} />
        : !ready ? <StateBox title={accountId ? "Hospital profile setup required" : "Seeker access required"} detail={accountId ? "The patient workflow is available to all Care Seeker hospitals. An approved account and a verified hospital name/city are required for permanent Patient IDs. Review the existing hospital profile in Admin → Users." : "The patient registry is available to shared-login Seeker Hospital accounts only."} />
        : patientId ? <>
          {patient.isLoading && !profile ? <View style={[styles.stateBox, { backgroundColor: c.card, borderColor: c.border }]}><Text style={{ color: c.mutedForeground }}>Loading patient record…</Text></View>
            : patient.isError && !profile ? <StateBox title={failureCopy(patient.error).title} detail={failureCopy(patient.error).detail} retry={() => void patient.refetch()} />
            : profile ? <>
              {patient.isError ? <View accessibilityRole="alert" style={[styles.stateBox, { minHeight: 70, backgroundColor: c.card, borderColor: c.border }]}><Text style={[styles.stateDetail, { color: c.destructive }]}>Could not refresh this record; the saved details remain visible.</Text><Pressable onPress={() => void patient.refetch()}><Text style={{ color: c.primary, marginTop: 5 }}>Retry</Text></Pressable></View> : null}
              <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[styles.eyebrow, { color: c.mutedForeground }]}>READ-ONLY PATIENT RECORD</Text>
                <Text style={[styles.patientName, { color: c.foreground }]}>{profile.fullName}</Text>
                <View style={[styles.idPill, { backgroundColor: c.primary + "14" }]}><Text style={[styles.idText, { color: c.primary }]}>{profile.perfusionPatientId}</Text></View>
                <Text style={[styles.meta, { color: c.mutedForeground }]}>{profile.age} years · {sexLabel(profile.sex)}</Text>
                <View style={[styles.rule, { backgroundColor: c.border }]} />
                <Text style={[styles.label, { color: c.mutedForeground }]}>SAVED PHONE NUMBERS</Text>
                <Text style={[styles.phone, { color: c.foreground }]}>{profile.mobileNumbers.length ? profile.mobileNumbers.join(" · ") : "No phone numbers recorded"}</Text>
              </View>
              <View style={styles.sectionHeading}><Text style={[styles.sectionTitle, { color: c.foreground }]}>Consultation history</Text><Text style={[styles.meta, { color: c.mutedForeground }]}>Newest first</Text></View>
              {history.isLoading && !history.data ? <View style={[styles.stateBox, { backgroundColor: c.card, borderColor: c.border }]}><Text style={{ color: c.mutedForeground }}>Loading linked bookings…</Text></View>
                : history.isError && !history.data ? <StateBox title={failureCopy(history.error).title} detail={failureCopy(history.error).detail} retry={() => void history.refetch()} />
                : !history.data?.consultations.length ? <StateBox title="No linked consultations yet" detail="The directory begins with future patient-linked bookings. Historic patients are not automatically merged." />
                : <>{history.isError ? <View accessibilityRole="alert" style={[styles.inlineError, { borderColor: c.border }]}><Text style={{ color: c.destructive, flex: 1 }}>Could not load the next history page. Existing entries remain visible.</Text><Pressable onPress={() => void history.refetch()}><Text style={{ color: c.primary, fontFamily: "Inter_600SemiBold" }}>Retry</Text></Pressable></View> : null}{history.data.consultations.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => router.push(`/case-file/${encodeURIComponent(item.id)}?history=1&patientId=${encodeURIComponent(patientId)}&hospitalAccountId=${encodeURIComponent(accountId)}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`View case file for ${item.serviceName}`}
                    testID={`patient-history-${item.id}`}
                    style={({ pressed }) => [styles.historyCard, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.84 : 1 }]}
                  >
                    <View style={styles.historyTop}><View style={{ flex: 1 }}><Text style={[styles.service, { color: c.foreground }]}>{item.serviceName}</Text><Text style={[styles.meta, { color: c.mutedForeground }]}>{item.providerName || "Consultant not recorded"}</Text></View><View style={styles.alignRight}><Text style={[styles.status, { color: c.primary }]}>{item.status.replace(/_/g, " ")}</Text><Text style={[styles.amount, { color: c.foreground }]}>₹{item.amount}</Text></View></View>
                    <View style={[styles.rule, { backgroundColor: c.border }]} />
                    <Text style={[styles.detailText, { color: c.mutedForeground }]}>Booked {dateLabel(item.createdAt)}</Text>
                    {item.appointmentSlot ? <Text style={[styles.detailText, { color: c.mutedForeground }]}>Appointment: {item.appointmentSlot}</Text> : null}
                    <View style={styles.historyBottom}><Text style={[styles.detailText, { color: c.mutedForeground }]}>{item.category === "first" ? "First consultation" : item.category === "follow_up" ? "Follow-up" : "Category not recorded"}</Text><Text style={[styles.openText, { color: c.primary }]}>Open case file  ›</Text></View>
                  </Pressable>
                ))}</>}
              {history.data?.consultations.length ? <View style={styles.paging}>
                <Pressable disabled={activeCursors.length <= 1} onPress={goPreviousPage} style={[styles.pageButton, { borderColor: c.border, opacity: activeCursors.length <= 1 ? 0.4 : 1 }]}><Text style={{ color: c.foreground }}>Previous</Text></Pressable>
                <Pressable disabled={!history.data.nextCursor || history.isFetching} onPress={() => history.data?.nextCursor && goNextPage(history.data.nextCursor)} style={[styles.pageButton, { borderColor: c.border, opacity: !history.data.nextCursor ? 0.4 : 1 }]}><Text style={{ color: c.foreground }}>Next</Text></Pressable>
              </View> : null}
            </> : null}
        </> : <>
          <View style={[styles.searchWrap, { backgroundColor: c.card, borderColor: c.border }]}><Feather name="search" size={16} color={c.mutedForeground} /><TextInput value={search} onChangeText={setSearch} maxLength={255} placeholder="Name, Patient ID, or phone" placeholderTextColor={c.mutedForeground} accessibilityLabel="Search hospital patients" testID="input-patient-search" style={[styles.search, { color: c.foreground }]} /></View>
          {directory.isLoading && !directory.data ? <View style={[styles.stateBox, { backgroundColor: c.card, borderColor: c.border }]}><Text style={{ color: c.mutedForeground }}>Loading patient directory…</Text></View>
            : directory.isError && !directory.data ? <StateBox title={failureCopy(directory.error).title} detail={failureCopy(directory.error).detail} retry={() => void directory.refetch()} />
            : !rows.length ? <StateBox title={query ? "No matching patients" : "No patients recorded yet"} detail="Patient history starts with future patient-linked bookings. Older records are not automatically merged." />
            : <>{directory.isError ? <View accessibilityRole="alert" style={[styles.inlineError, { borderColor: c.border }]}><Text style={{ color: c.destructive, flex: 1 }}>Could not load this directory page. Existing entries remain visible.</Text><Pressable onPress={() => void directory.refetch()}><Text style={{ color: c.primary, fontFamily: "Inter_600SemiBold" }}>Retry</Text></Pressable></View> : null}{rows.map((row) => <Pressable key={row.id} onPress={() => router.push(`/patients/${encodeURIComponent(row.id)}`)} accessibilityRole="button" testID={`directory-patient-${row.id}`} style={({ pressed }) => [styles.patientRow, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.84 : 1 }]}>
              <View style={[styles.avatar, { backgroundColor: c.primary + "15" }]}><Feather name="user" size={18} color={c.primary} /></View>
              <View style={{ flex: 1 }}><Text style={[styles.rowName, { color: c.foreground }]}>{row.fullName}</Text><Text style={[styles.idText, { color: c.primary }]}>{row.perfusionPatientId}</Text><Text style={[styles.meta, { color: c.mutedForeground }]}>{row.age} years · {sexLabel(row.sex)}</Text><Text style={[styles.meta, { color: c.mutedForeground }]} numberOfLines={1}>{row.mobileNumbers.join(" · ") || "No phone recorded"}</Text></View>
              <Feather name="chevron-right" size={18} color={c.mutedForeground} />
            </Pressable>)}</>}
          {directory.data?.patients.length ? <View style={styles.paging}>
            <Pressable disabled={activeCursors.length <= 1} onPress={goPreviousPage} style={[styles.pageButton, { borderColor: c.border, opacity: activeCursors.length <= 1 ? 0.4 : 1 }]}><Text style={{ color: c.foreground }}>Previous</Text></Pressable>
            <Pressable disabled={!directory.data.nextCursor || directory.isFetching} onPress={() => directory.data?.nextCursor && goNextPage(directory.data.nextCursor)} style={[styles.pageButton, { borderColor: c.border, opacity: !directory.data.nextCursor ? 0.4 : 1 }]}><Text style={{ color: c.foreground }}>Next</Text></Pressable>
          </View> : null}
        </>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 12, marginBottom: 2 },
  back: { width: 40, height: 40, borderWidth: 1, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontFamily: "Inter_600SemiBold", fontSize: 10, letterSpacing: 1.25 },
  heading: { fontFamily: "Sora_600SemiBold", fontSize: 22, marginTop: 1 },
  intro: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 18, marginBottom: 2 },
  searchWrap: { borderWidth: 1, borderRadius: 14, minHeight: 48, paddingHorizontal: 13, alignItems: "center", flexDirection: "row", gap: 9 },
  search: { flex: 1, fontFamily: "Inter_400Regular", fontSize: 14, minHeight: 46 },
  card: { borderWidth: 1, borderRadius: 18, padding: 18 },
  patientName: { fontFamily: "Sora_600SemiBold", fontSize: 24, marginTop: 8 },
  idPill: { alignSelf: "flex-start", borderRadius: 7, paddingHorizontal: 9, paddingVertical: 5, marginTop: 10 },
  idText: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
  meta: { fontFamily: "Inter_400Regular", fontSize: 12, marginTop: 4 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 13 },
  label: { fontFamily: "Inter_600SemiBold", fontSize: 10, letterSpacing: 1 },
  phone: { fontFamily: "Inter_500Medium", fontSize: 14, marginTop: 6 },
  sectionHeading: { marginTop: 3, marginBottom: 1 },
  sectionTitle: { fontFamily: "Sora_600SemiBold", fontSize: 19 },
  stateBox: { minHeight: 165, borderWidth: 1, borderRadius: 17, alignItems: "center", justifyContent: "center", padding: 23 },
  stateTitle: { fontFamily: "Inter_600SemiBold", fontSize: 15, textAlign: "center", marginTop: 10 },
  stateDetail: { fontFamily: "Inter_400Regular", fontSize: 13, textAlign: "center", lineHeight: 19, marginTop: 5 },
  inlineError: { borderWidth: 1, borderRadius: 11, padding: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  retry: { minHeight: 40, borderWidth: 1, borderRadius: 11, paddingHorizontal: 16, justifyContent: "center", marginTop: 14 },
  patientRow: { borderWidth: 1, borderRadius: 15, padding: 13, flexDirection: "row", alignItems: "center", gap: 11 },
  avatar: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  rowName: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  historyCard: { borderWidth: 1, borderRadius: 16, padding: 15 },
  historyTop: { flexDirection: "row", gap: 8 },
  service: { fontFamily: "Inter_600SemiBold", fontSize: 15 },
  alignRight: { alignItems: "flex-end" },
  status: { fontFamily: "Inter_600SemiBold", fontSize: 10, textTransform: "capitalize" },
  amount: { fontFamily: "Inter_600SemiBold", fontSize: 14, marginTop: 3 },
  detailText: { fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 16 },
  historyBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  openText: { fontFamily: "Inter_600SemiBold", fontSize: 11 },
  paging: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  pageButton: { minHeight: 42, minWidth: 110, borderWidth: 1, borderRadius: 12, paddingHorizontal: 15, alignItems: "center", justifyContent: "center" },
});
