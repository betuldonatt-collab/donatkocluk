import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/coach/checklist", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("sonner", () => ({ toast: { success: () => {}, error: () => {} } }));
vi.mock("@/app/coach/checklist/actions", () => ({ setChecklistMark: vi.fn() }));

import { ChecklistClient } from "@/app/coach/checklist/_components/checklist-client";
import { CoachSidebar } from "@/app/coach/_components/coach-sidebar";
import type { ChecklistCard } from "./checklist-cards";
import type { ChecklistData } from "./checklist-data";

const card =(over: Partial<ChecklistCard["student"]> = {}, reasons: ChecklistCard["reasons"] = []): ChecklistCard => ({
  student: {
    id: "s-ayse",
    full_name: "Ayşe Yılmaz",
    exam_type: "YKS",
    phone: "0543 204 66 83",
    parents: [{ name: "Eda Hn", phone: "0532 111 22 33" }],
    ...over,
  },
  reasons: reasons.length
    ? reasons
    : [
        { kind: "unmarked", label: "Görevleri işaretlenmemiş", detail: "2 görev: Fen testi, Paragraf", items: ["Fen testi", "Paragraf"] },
        { kind: "inactive", label: "Aktif değil", detail: "Son 3 gündür görevlerinde hareket yok." },
      ],
  weekCompletionPct: 42,
  todayTasks: [
    { title: "Matematik 30 soru", status: "pending" },
    { title: "Fizik video", status: "done" },
  ],
});

const render = (data: Partial<ChecklistData> = {}, canEdit = true) =>
  renderToStaticMarkup(<ChecklistClient initial={{ cards: [card()], doneToday: [], hidden: [], degraded: false, ...data }} today="2026-10-26" canEdit={canEdit} />);

describe("Check List page", () => {
  it("one card per student: name, every reason in full, week completion and today's tasks", () => {
    const html = render();
    expect(html).toContain("Ayşe Yılmaz");
    expect(html).toContain("2 görev: Fen testi, Paragraf");
    expect(html).toContain("Son 3 gündür görevlerinde hareket yok.");
    expect(html).toContain("Bu hafta %42");
    expect(html).toContain("Matematik 30 soru");
    expect(html).toContain("Fizik video");
    expect(html).toContain("Bugünkü görevleri (2)");
  });

  it("the draft is ready in the box and the WhatsApp button opens it for the student's number; calling is one tap", () => {
    const html = render();
    expect(html).toContain("WhatsApp&#x27;ta aç");
    expect(html).toContain("https://wa.me/905432046683?text=");
    expect(html).toContain("tel:+905432046683");
    expect(html).toContain("Öğrenci");
    expect(html).toContain("0543 204 66 83");
    // the parent can be called from the same card, the name standing alone (no Turkish ending glued on)
    expect(html).toContain("tel:+905321112233");
    expect(html).toContain("Veliyi ara (Eda Hn)");
    expect(html).not.toMatch(/Eda Hn['’]/);
  });

  it("with two parents the report card offers a choice of whose message it is, and each can be called", () => {
    const html = render({
      cards: [
        card(
          {
            parents: [
              { name: "Eda Yılmaz", phone: "905321112233" },
              { name: "Ahmet Yılmaz", phone: "905333334455" },
            ],
          },
          [{ kind: "reportCard", label: "Karne bekliyor", detail: "2. dönem karnesi taslak halinde.", cycles: [2] }],
        ),
      ],
    });
    expect(html).toContain("Hangi veli:");
    expect(html).toContain("Alıcı: <span");
    expect(html).toContain("Eda Yılmaz (veli)");
    expect(html).toContain("tel:+905321112233");
    expect(html).toContain("tel:+905333334455");
    // one parent: no choice to make
    expect(render({ cards: [card({}, [{ kind: "reportCard", label: "Karne bekliyor", detail: "x", cycles: [2] }])] })).not.toContain("Hangi veli:");
  });

  it("a student without a number gets a disabled WhatsApp button and a plain note, not a dead link", () => {
    const html = render({ cards: [card({ phone: null })] });
    expect(html).toContain("numara kayıtlı değil");
    expect(html).not.toContain("https://wa.me/");
    expect(html).toContain("Öğrenci numarası yok");
  });

  it("'Bugün halloldu' and 'Gizle' are there for the coach, and not while an admin is only viewing", () => {
    expect(render()).toContain("Bugün halloldu");
    expect(render()).toContain("Gizle");
    const viewing = render({}, false);
    expect(viewing).not.toContain("Bugün halloldu");
    expect(viewing).not.toContain("Gizle");
  });

  it("with nothing to do it says so, and when the data could not be read it says THAT instead of 'nothing to do'", () => {
    expect(render({ cards: [] })).toContain("Bugün ilgilenecek öğrenci yok");
    const broken = render({ cards: [], degraded: true });
    expect(broken).toContain("Liste okunamadı");
    expect(broken).toContain("Bazı bilgiler okunamadı");
    expect(broken).not.toContain("Bugün ilgilenecek öğrenci yok");
  });

  it("done-today and hidden students sit in their own folded sections", () => {
    const html = render({
      cards: [],
      doneToday: [card({ id: "s-mert", full_name: "Mert Kaya" })],
      hidden: [{ id: "s-test", full_name: "Test Hesabı", phone: null, parents: [] }],
    });
    expect(html).toContain("Bugün halledilenler (1)");
    expect(html).toContain("Geri al");
    expect(html).toContain("Gizlenenler (1)");
    expect(html).toContain("Test Hesabı");
    expect(html).toContain("Geri getir");
  });
});

describe("the side menu", () => {
  it("has a Check List entry next to Ana Sayfa, and Bildirimler is still there", () => {
    const html = renderToStaticMarkup(<CoachSidebar />);
    expect(html).toContain("/coach/checklist");
    expect(html).toContain("Check List");
    expect(html).toContain("Bildirimler");
    expect(html.indexOf("Ana Sayfa")).toBeLessThan(html.indexOf("Check List"));
  });
});
