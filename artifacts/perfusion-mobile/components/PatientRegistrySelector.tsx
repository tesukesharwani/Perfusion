import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { apiFetch } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";
import type { RegistryPatient } from "@workspace/api-client-react";

type Props = {
  selected: RegistryPatient | null;
  onSelect: (patient: RegistryPatient | null) => void;
  hospitalAccountId?: string;
  cacheScope?: string;
};

export function PatientRegistrySelector({ selected, onSelect, hospitalAccountId, cacheScope }: Props) {
  const palette = useColors();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const patients = useQuery<RegistryPatient[]>({
    queryKey: ["mobile-hospital-patients", cacheScope || "missing-account", query],
    enabled: !!query && !!cacheScope,
    queryFn: async () => {
      const params = new URLSearchParams({ q: query });
      if (hospitalAccountId) params.set("hospitalAccountId", hospitalAccountId);
      const response = await apiFetch(`/api/patients?${params.toString()}`);
      if (!response.ok) throw new Error("Could not search hospital patients.");
      return response.json();
    },
  });
  return (
    <View style={{ gap: 8, padding: 12, borderWidth: 1, borderColor: palette.border, borderRadius: 12, backgroundColor: palette.card }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ color: palette.foreground, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>Hospital patient</Text>
        {selected ? <Pressable onPress={() => { onSelect(null); setSearch(""); }} accessibilityRole="button" style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 8 }}><Text style={{ color: palette.primary, fontFamily: "Inter_600SemiBold" }}>New patient</Text></Pressable> : null}
      </View>
      {selected ? (
        <View accessibilityLiveRegion="polite">
          <Text style={{ color: palette.foreground, fontFamily: "Inter_600SemiBold" }}>{selected.fullName} [{selected.perfusionPatientId}]</Text>
          <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>{selected.age} years · {selected.sex} · {selected.mobileNumbers.join(", ") || "No saved phone"}</Text>
        </View>
      ) : (
        <>
          <TextInput value={search} maxLength={255} onChangeText={setSearch} placeholder="Search name, Patient ID or phone" placeholderTextColor={palette.mutedForeground} accessibilityLabel="Search hospital patients" style={{ minHeight: 44, borderWidth: 1, borderColor: palette.border, borderRadius: 9, paddingHorizontal: 11, color: palette.foreground, backgroundColor: palette.background }} />
          {patients.isLoading && query ? <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>Searching patients…</Text> : null}
          {cacheScope && patients.isError ? <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Text accessibilityRole="alert" style={{ color: palette.destructive, flex: 1 }}>Could not search patients.</Text><Pressable onPress={() => void patients.refetch()} accessibilityRole="button" style={{ minHeight: 40, justifyContent: "center" }}><Text style={{ color: palette.primary, fontFamily: "Inter_600SemiBold" }}>Retry</Text></Pressable></View> : null}
          {cacheScope && !!query && !patients.isLoading && !patients.isError && !patients.data?.length ? <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>No matching patients. Continue as a new patient.</Text> : null}
          {cacheScope ? patients.data?.map((patient) => (
            <Pressable key={patient.id} onPress={() => onSelect(patient)} accessibilityRole="button" accessibilityLabel={`Select ${patient.fullName}, Patient ID ${patient.perfusionPatientId}`} style={{ minHeight: 48, justifyContent: "center", paddingVertical: 5, borderTopWidth: 1, borderTopColor: palette.border }}>
              <Text style={{ color: palette.foreground, fontFamily: "Inter_600SemiBold" }}>{patient.fullName} [{patient.perfusionPatientId}]</Text>
              <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>{patient.age} years · {patient.sex} · {patient.mobileNumbers.join(", ")}</Text>
            </Pressable>
          )) : null}
          {query && !patients.isError ? null : <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Feather name="search" size={13} color={palette.mutedForeground} /><Text style={{ color: palette.mutedForeground, fontSize: 12 }}>Search this hospital’s registry only</Text></View>}
        </>
      )}
    </View>
  );
}
