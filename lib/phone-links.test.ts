import { describe, expect, it } from "vitest";

import { formatPhoneForDisplay, normalizePhone, telLink, whatsappLink } from "./phone-links";

describe("normalizePhone", () => {
  it("reads a Turkish mobile however it was typed", () => {
    for (const raw of ["0543 204 66 83", "+90 543 204 66 83", "543-204-6683", "5432046683", "905432046683", "0090 543 204 66 83", " (0543) 2046683 "]) {
      expect(normalizePhone(raw), raw).toBe("905432046683");
    }
  });

  it("keeps another country's number written with a plus", () => {
    expect(normalizePhone("+49 151 1234 5678")).toBe("4915112345678");
  });

  it("gives null for what cannot be a phone number", () => {
    for (const raw of [null, undefined, "", "   ", "abc", "12345", "0543 204 66", "+90 543 204 66", "+1"]) {
      expect(normalizePhone(raw), String(raw)).toBeNull();
    }
  });
});

describe("whatsappLink", () => {
  it("opens a chat with the message already written, encoded", () => {
    const link = whatsappLink("0543 204 66 83", "Ayşe merhaba, nasılsın?\nBugün konuşalım 🙏");
    expect(link).toBe(`https://wa.me/905432046683?text=${encodeURIComponent("Ayşe merhaba, nasılsın?\nBugün konuşalım 🙏")}`);
  });

  it("no link without a usable number, or for a Turkish landline", () => {
    expect(whatsappLink(null, "x")).toBeNull();
    expect(whatsappLink("not a number", "x")).toBeNull();
    expect(whatsappLink("0212 555 11 22", "x")).toBeNull();
  });
});

describe("telLink", () => {
  it("dials in international form, landlines included", () => {
    expect(telLink("0543 204 66 83")).toBe("tel:+905432046683");
    expect(telLink("0212 555 11 22")).toBe("tel:+902125551122");
    expect(telLink("")).toBeNull();
  });
});

describe("formatPhoneForDisplay", () => {
  it("shows a Turkish number in the familiar grouping and anything else as typed", () => {
    expect(formatPhoneForDisplay("905432046683")).toBe("0543 204 66 83");
    expect(formatPhoneForDisplay("+49 151 1234 5678")).toBe("+49 151 1234 5678");
    expect(formatPhoneForDisplay(null)).toBe("");
  });
});
