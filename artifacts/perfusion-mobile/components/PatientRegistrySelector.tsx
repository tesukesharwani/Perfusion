import { useQuery } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { apiFetch } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";
import type { RegistryPatient } from "@workspace/api-client-react";

type Props = {
  search: string;
  selected: RegistryPatient | null;
  onSelect: (patient: RegistryPatient | null) => void;
  hospitalAccountId?: string;
  cacheScope?: string;
};

export function PatientRegistrySelector({ search, selected, onSelect, hospitalAccountId, cacheScope }: Props) {
  const palette = useColors();
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const patients = useQuery<RegistryPatient[]>({
    queryKey: ["mobile-hospital-patients", cacheScope || "missing-account", hospitalAccountId || cacheScope || "missing-account", query],
    enabled: !!query && query.length <= 255 && !!cacheScope && !selected,
    queryFn: async () => {
      const params = new URLSearchParams({ q: query });
      if (hospitalAccountId) params.set("hospitalAccountId", hospitalAccountId);
      const response = await apiFetch(`/api/patients?${params.toString()}`);
      if (!response.ok) throw new Error("Could not search hospital patients.");
      return response.json();
    },
  });
  return (
    <>
      {selected ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>[{selected.perfusionPatientId}]</Text>
          <Pressable onPress={() => onSelect(null)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }}>
            <Text style={{ color: palette.primary, fontFamily: "Inter_600SemiBold" }}>Change patient</Text>
          </Pressable>
        </View>
      ) : cacheScope && query && query === search.trim() && (patients.isLoading || patients.isError || patients.data?.length) ? (
        <View style={{ gap: 8, borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 10, backgroundColor: palette.card }}>
          {patients.isLoading && query ? <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>Searching patients…</Text> : null}
          {cacheScope && patients.isError ? <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Text accessibilityRole="alert" style={{ color: palette.destructive, flex: 1 }}>Could not search patients.</Text><Pressable onPress={() => void patients.refetch()} accessibilityRole="button" style={{ minHeight: 40, justifyContent: "center" }}><Text style={{ color: palette.primary, fontFamily: "Inter_600SemiBold" }}>Retry</Text></Pressable></View> : null}
          {cacheScope ? patients.data?.map((patient) => (
            <Pressable key={patient.id} onPress={() => onSelect(patient)} accessibilityRole="button" accessibilityLabel={`Select ${patient.fullName}${patient.age != null ? `, ${patient.age} years` : ""}${patient.sex ? `, ${patient.sex}` : ""}, Patient ID ${patient.perfusionPatientId}`} style={{ minHeight: 48, justifyContent: "center", paddingVertical: 5, borderTopWidth: 1, borderTopColor: palette.border }}>
              <Text style={{ color: palette.foreground, fontFamily: "Inter_600SemiBold" }}>{patient.fullName} [{patient.perfusionPatientId}]</Text>
              <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>{patient.age != null ? `${patient.age} years` : ""}{patient.age != null && patient.sex ? " · " : ""}{patient.sex}</Text>
            </Pressable>
          )) : null}
        </View>
      ) : null}
    </>
  );
}
