import React from "react";
import { useLocalSearchParams } from "expo-router";
import { PatientRegistryScreen } from "@/components/PatientRegistryScreens";

export default function PatientHistoryRoute() {
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  return <PatientRegistryScreen patientId={patientId} />;
}
