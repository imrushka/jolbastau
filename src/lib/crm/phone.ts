/** Digits only, international format; Kazakhstan/Russia "8…" and bare 10-digit numbers become "7…". */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("8")) d = "7" + d.slice(1);
  else if (d.length === 10 && /^[79]/.test(d)) d = "7" + d;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

/** 77071234567 → +7 707 123 45 67; anything else → +digits. */
export function formatPhone(digits: string | null | undefined): string {
  if (!digits) return "";
  const m = /^7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(digits);
  return m ? `+7 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : `+${digits}`;
}

/** True when a "name" is really just the phone number (Wazzup sends that for unsaved contacts). */
export function looksLikePhone(name: string): boolean {
  return /^[+\d\s()-]{7,}$/.test(name.trim());
}
