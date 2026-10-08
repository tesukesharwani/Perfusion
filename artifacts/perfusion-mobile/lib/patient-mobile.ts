export function isValidPatientMobile(value: string) {
  const normalized = value.trim().replace(/[()\s-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(normalized) || /^[6-9]\d{9}$/.test(normalized);
}
