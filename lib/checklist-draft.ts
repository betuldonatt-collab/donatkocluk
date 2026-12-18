import { draftMessage, recipientFor, type MessageRecipient } from "@/lib/checklist-messages";
import type { ChecklistCard, ChecklistReason } from "@/lib/checklist-cards";
import { formatPhoneForDisplay, telLink, whatsappLink } from "@/lib/phone-links";

// What the message panel of a card shows for one situation: the draft, who it goes to, and the buttons' links. Everything the page
// draws is decided here, so it can be tested without a browser.

export type CardDraft = {
  reason: ChecklistReason;
  recipient: MessageRecipient;
  // "Eda Yılmaz (veli)" / "Veli" / "Öğrenci"
  recipientLabel: string;
  // The number as shown ("0543 204 66 83"), "" when none is on file.
  phoneDisplay: string;
  // Text to put in the box: the coach's own edit when there is one, otherwise the template.
  text: string;
  // null when the recipient has no usable mobile number: the page then says so instead of showing a button that goes nowhere.
  whatsappHref: string | null;
  telHref: string | null;
};

// `parentIndex`: which of the student's parents a parent-bound draft (the report card) is for. Out of range falls back to the first.
export function buildCardDraft(card: ChecklistCard, reason: ChecklistReason, variant: number, edited?: string, parentIndex = 0): CardDraft {
  const { student } = card;
  const recipient = recipientFor(reason.kind);
  const parent = student.parents[parentIndex] ?? student.parents[0] ?? null;
  const parentName = parent?.name?.trim() || null;
  const phone = recipient === "parent" ? (parent?.phone ?? null) : student.phone;
  const text =
    edited ??
    draftMessage(
      reason.kind,
      {
        studentName: student.full_name,
        parentName,
        items: reason.items,
        count: reason.count,
        subjects: reason.subjects,
        completionPct: reason.completionPct,
      },
      variant,
    );
  return {
    reason,
    recipient,
    recipientLabel: recipient === "parent" ? (parentName ? `${parentName} (veli)` : "Veli") : "Öğrenci",
    phoneDisplay: formatPhoneForDisplay(phone),
    text,
    whatsappHref: whatsappLink(phone, text),
    telHref: telLink(phone),
  };
}
