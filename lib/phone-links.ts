// Turns a phone number as the coach typed it into the links she taps: "WhatsApp'ta aç" (a chat with the message already written -- she
// presses send herself, nothing is ever sent by the site) and "Ara" (the phone's dialler).
//
// Numbers are typed every which way ("0543 204 66 83", "+90 543 204 66 83", "543-2046683", "5432046683"), so they are normalised to
// international digits first. Only Turkish numbers (and numbers already written with a "+" / "00" country code) are understood; anything
// else gives null and the card simply shows no button, instead of a link to a wrong number.

// "905432046683" (no plus sign), or null when the number cannot be read as a phone number.
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const international = trimmed.startsWith("+") || trimmed.startsWith("00");
  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (international) {
    // Another country (or Turkey written out in full): 8-15 digits is the E.164 range.
    if (digits.startsWith("90")) return digits.length === 12 ? digits : null;
    return digits.length >= 8 && digits.length <= 15 ? digits : null;
  }
  if (digits.length === 12 && digits.startsWith("90")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return `90${digits.slice(1)}`;
  if (digits.length === 10) return `90${digits}`;
  return null;
}

// A mobile number: the only kind WhatsApp can be opened on. (Turkish mobiles start with 5 after the country code.)
function isTurkishMobile(normalized: string): boolean {
  return normalized.startsWith("905") && normalized.length === 12;
}

// https://wa.me/<number>?text=<message>, or null when there is no usable mobile number.
export function whatsappLink(phone: string | null | undefined, message: string): string | null {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  // Another country's mobile cannot be told apart from a landline here, so it is allowed; a Turkish landline is not.
  if (normalized.startsWith("90") && !isTurkishMobile(normalized)) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

// tel:+90... for the phone's dialler (landlines included), or null.
export function telLink(phone: string | null | undefined): string | null {
  const normalized = normalizePhone(phone);
  return normalized ? `tel:+${normalized}` : null;
}

// "0543 204 66 83" for display. Anything that is not a Turkish number is shown as typed.
export function formatPhoneForDisplay(phone: string | null | undefined): string {
  const normalized = normalizePhone(phone);
  if (!normalized || !normalized.startsWith("90") || normalized.length !== 12) return phone?.trim() ?? "";
  const n = normalized.slice(2);
  return `0${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6, 8)} ${n.slice(8, 10)}`;
}
