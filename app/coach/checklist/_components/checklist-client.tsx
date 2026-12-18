"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronDown, Copy, ExternalLink, EyeOff, ListChecks, MessageCircle, Phone, RefreshCw, Undo2, Eye } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { startingVariant, type MessageReason } from "@/lib/checklist-messages";
import { buildCardDraft } from "@/lib/checklist-draft";
import type { ChecklistCard, ChecklistProfile } from "@/lib/checklist-cards";
import type { ChecklistData } from "@/lib/checklist-data";
import { formatPhoneForDisplay, telLink } from "@/lib/phone-links";
import { setChecklistMark, type ChecklistMark } from "../actions";

const REASON_STYLE: Record<MessageReason, string> = {
  missingTasks: "bg-red-100 text-red-700",
  unmarked: "bg-orange-100 text-orange-700",
  inactive: "bg-orange-100 text-orange-700",
  analysis: "bg-amber-100 text-amber-700",
  reportCard: "bg-blue-100 text-blue-700",
  lowPerformance: "bg-red-100 text-red-700",
};

// A task's state for the small list on the card: a symbol and a word, so it never depends on colour alone.
const TASK_STATE: Record<string, { symbol: string; label: string }> = {
  done: { symbol: "✓", label: "yapıldı" },
  half_done: { symbol: "◐", label: "yarım" },
  not_done: { symbol: "✗", label: "yapılmadı" },
  pending: { symbol: "○", label: "bekliyor" },
};

function formatToday(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

function StudentCard({
  card,
  today,
  canEdit,
  onMark,
  busy,
  isDone,
}: {
  card: ChecklistCard;
  today: string;
  canEdit: boolean;
  onMark: (card: ChecklistCard, mark: ChecklistMark) => void;
  busy: boolean;
  isDone: boolean;
}) {
  const { student } = card;
  const [activeKind, setActiveKind] = useState<MessageReason>(card.reasons[0].kind);
  // The wording shown per situation (starts at a stable pick per student and day), and what the coach typed over it.
  const [variants, setVariants] = useState<Partial<Record<MessageReason, number>>>({});
  const [edits, setEdits] = useState<Partial<Record<MessageReason, string>>>({});
  // Which parent a message to the parent is for (a student can have both parents' accounts linked).
  const [parentIndex, setParentIndex] = useState(0);

  const reason = card.reasons.find((r) => r.kind === activeKind) ?? card.reasons[0];
  const variant = variants[reason.kind] ?? startingVariant(student.id, today);
  const draft = buildCardDraft(card, reason, variant, edits[reason.kind], parentIndex);
  const parentChoices = draft.recipient === "parent" && student.parents.length > 1 ? student.parents : [];

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft.text);
      toast.success("Mesaj kopyalandı.");
    } catch {
      toast.error("Kopyalanamadı, metni elle seçip kopyalayabilirsin.");
    }
  }

  const studentCall = telLink(student.phone);

  return (
    <article className={cn("bg-card border-border rounded-lg border p-4 shadow-sm sm:p-5", isDone && "opacity-70")}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/coach/students/${student.id}`} className="text-foreground text-lg font-semibold hover:underline">
            {student.full_name?.trim() || "Öğrenci"}
          </Link>
          {student.exam_type && <span className="text-muted-foreground ml-2 text-xs">{student.exam_type}</span>}
        </div>
        {card.weekCompletionPct !== null && (
          <div className="w-40 shrink-0" title="Bu haftaki görevlerinin tamamlanma oranı">
            <p className="text-muted-foreground text-xs">Bu hafta %{card.weekCompletionPct}</p>
            <div className="bg-muted mt-1 h-2 overflow-hidden rounded-full">
              <div className="bg-primary h-full rounded-full" style={{ width: `${Math.min(100, card.weekCompletionPct)}%` }} />
            </div>
          </div>
        )}
      </header>

      <ul className="mt-3 space-y-2">
        {card.reasons.map((r) => (
          <li key={r.kind} className="flex items-start gap-2 text-sm sm:text-base">
            <span className={cn("mt-0.5 shrink-0 rounded px-2 py-0.5 text-xs font-medium", REASON_STYLE[r.kind])}>{r.label}</span>
            <span className="text-foreground min-w-0 flex-1 break-words">{r.detail}</span>
          </li>
        ))}
      </ul>

      {card.todayTasks.length > 0 && (
        <details className="mt-3" open>
          <summary className="text-muted-foreground cursor-pointer text-sm font-medium">Bugünkü görevleri ({card.todayTasks.length})</summary>
          <ul className="mt-2 space-y-1">
            {card.todayTasks.map((t, i) => {
              const state = TASK_STATE[t.status] ?? { symbol: "○", label: t.status };
              return (
                <li key={`${t.title}-${i}`} className="flex items-start gap-2 text-sm sm:text-base">
                  <span className="text-muted-foreground w-5 shrink-0 text-center" aria-hidden>
                    {state.symbol}
                  </span>
                  <span className="min-w-0 flex-1 break-words">{t.title || "Görev"}</span>
                  <span className="text-muted-foreground shrink-0 text-xs">{state.label}</span>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      <section className="border-border mt-4 rounded-md border p-3" aria-label="Mesaj taslağı">
        <div className="flex flex-wrap gap-1.5">
          {card.reasons.map((r) => (
            <button
              key={r.kind}
              type="button"
              onClick={() => setActiveKind(r.kind)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors sm:text-sm",
                r.kind === reason.kind ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-accent",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>

        {parentChoices.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
            <span className="text-muted-foreground">Hangi veli:</span>
            {parentChoices.map((p, i) => (
              <button
                key={`${p.name ?? ""}-${p.phone ?? ""}-${i}`}
                type="button"
                onClick={() => setParentIndex(i)}
                className={cn(
                  "rounded-full border px-3 py-1 font-medium transition-colors",
                  i === parentIndex ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-accent",
                )}
              >
                {p.name?.trim() || `Veli ${i + 1}`}
              </button>
            ))}
          </div>
        )}
        <p className="text-muted-foreground mt-3 text-xs sm:text-sm">
          Alıcı: <span className="text-foreground font-medium">{draft.recipientLabel}</span>
          {draft.phoneDisplay ? ` · ${draft.phoneDisplay}` : " · numara kayıtlı değil"}
        </p>
        <Textarea
          className="mt-2 min-h-28 text-base"
          value={draft.text}
          onChange={(e) => setEdits((prev) => ({ ...prev, [reason.kind]: e.target.value }))}
          aria-label="Mesaj metni"
        />

        <div className="mt-3 flex flex-wrap gap-2">
          {draft.whatsappHref ? (
            <Button asChild size="sm">
              <a href={draft.whatsappHref} target="_blank" rel="noopener noreferrer">
                <MessageCircle />
                WhatsApp&apos;ta aç
              </a>
            </Button>
          ) : (
            <Button size="sm" disabled title="Bu kişinin geçerli bir cep numarası kayıtlı değil">
              <MessageCircle />
              WhatsApp&apos;ta aç
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={copy}>
            <Copy />
            Kopyala
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setVariants((prev) => ({ ...prev, [reason.kind]: variant + 1 }));
              setEdits((prev) => ({ ...prev, [reason.kind]: undefined }));
            }}
          >
            <RefreshCw />
            Başka metin
          </Button>
        </div>
      </section>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {studentCall ? (
            <a href={studentCall} className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline">
              <Phone className="size-4" />
              Öğrenciyi ara · {formatPhoneForDisplay(student.phone)}
            </a>
          ) : (
            <span className="text-muted-foreground">Öğrenci numarası yok</span>
          )}
          {student.parents.map((p, i) => {
            const call = telLink(p.phone);
            if (!call) return null;
            return (
              <a key={`${p.name ?? ""}-${p.phone}-${i}`} href={call} className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline">
                <Phone className="size-4" />
                {/* "Veliyi ara (Eda Hn)": the name stands alone -- a Turkish ending glued to a name is right or wrong by its vowels. */}
                Veliyi ara{p.name?.trim() ? ` (${p.name.trim()})` : ""} · {formatPhoneForDisplay(p.phone)}
              </a>
            );
          })}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {isDone ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onMark(card, "undoDone")}>
                <Undo2 />
                Geri al
              </Button>
            ) : (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onMark(card, "doneToday")}>
                <Check />
                Bugün halloldu
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onMark(card, "hide")} title="Bu öğrenciyi Check List'ten kaldırır (örneğin test hesabı)">
              <EyeOff />
              Gizle
            </Button>
          </div>
        )}
      </footer>
    </article>
  );
}

export function ChecklistClient({ initial, today, canEdit }: { initial: ChecklistData; today: string; canEdit: boolean }) {
  const router = useRouter();
  const [cards, setCards] = useState(initial.cards);
  const [doneToday, setDoneToday] = useState(initial.doneToday);
  const [hidden, setHidden] = useState(initial.hidden);
  const [busyId, setBusyId] = useState<string | null>(null);
  // The buttons move cards around at once (without waiting for the server); when the server sends fresh data (router.refresh after "Geri
  // getir") the lists are taken from it again.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setCards(initial.cards);
    setDoneToday(initial.doneToday);
    setHidden(initial.hidden);
  }

  async function mark(card: ChecklistCard, kind: ChecklistMark) {
    setBusyId(card.student.id);
    try {
      const result = await setChecklistMark(card.student.id, kind);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const id = card.student.id;
      if (kind === "doneToday") {
        setCards((prev) => prev.filter((c) => c.student.id !== id));
        setDoneToday((prev) => [card, ...prev]);
        toast.success("Bugün için kaldırıldı. Yarın sorun sürüyorsa tekrar çıkar.");
      } else if (kind === "undoDone") {
        setDoneToday((prev) => prev.filter((c) => c.student.id !== id));
        setCards((prev) => [...prev, card]);
      } else if (kind === "hide") {
        setCards((prev) => prev.filter((c) => c.student.id !== id));
        setDoneToday((prev) => prev.filter((c) => c.student.id !== id));
        setHidden((prev) => [...prev, card.student]);
        toast.success("Gizlendi. Sayfanın altındaki \"Gizlenenler\" bölümünden geri getirebilirsin.");
      }
    } catch {
      toast.error("İşlem yapılamadı, lütfen tekrar dene.");
    } finally {
      setBusyId(null);
    }
  }

  async function unhide(profile: ChecklistProfile) {
    setBusyId(profile.id);
    try {
      const result = await setChecklistMark(profile.id, "unhide");
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setHidden((prev) => prev.filter((p) => p.id !== profile.id));
      // The card (if the student has anything to chase) comes back with fresh data.
      router.refresh();
    } catch {
      toast.error("İşlem yapılamadı, lütfen tekrar dene.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-foreground text-2xl font-semibold">Check List</h1>
        <p className="text-muted-foreground text-sm">
          Bugün · {formatToday(today)}
          {cards.length > 0 && ` · ${cards.length} öğrenci`}
        </p>
      </header>

      {initial.degraded && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>Bazı bilgiler okunamadı, bu liste eksik olabilir. Sayfayı yenileyip tekrar dene.</p>
        </div>
      )}

      {cards.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title={initial.degraded ? "Liste okunamadı" : "Bugün ilgilenecek öğrenci yok"}
          description={initial.degraded ? undefined : "Aktif olmayan, görevini işaretlemeyen, analizi bekleyen ya da karnesi hazır öğrenci çıkınca burada görünür."}
        />
      ) : (
        <div className="space-y-4">
          {cards.map((card) => (
            <StudentCard key={card.student.id} card={card} today={today} canEdit={canEdit} onMark={mark} busy={busyId === card.student.id} isDone={false} />
          ))}
        </div>
      )}

      {doneToday.length > 0 && (
        <details className="space-y-3">
          <summary className="text-muted-foreground flex cursor-pointer items-center gap-1 text-sm font-medium">
            <ChevronDown className="size-4" />
            Bugün halledilenler ({doneToday.length})
          </summary>
          <div className="mt-3 space-y-4">
            {doneToday.map((card) => (
              <StudentCard key={card.student.id} card={card} today={today} canEdit={canEdit} onMark={mark} busy={busyId === card.student.id} isDone />
            ))}
          </div>
        </details>
      )}

      {hidden.length > 0 && (
        <details>
          <summary className="text-muted-foreground flex cursor-pointer items-center gap-1 text-sm font-medium">
            <ChevronDown className="size-4" />
            Gizlenenler ({hidden.length})
          </summary>
          <ul className="mt-3 space-y-2">
            {hidden.map((p) => (
              <li key={p.id} className="bg-card border-border flex items-center justify-between gap-3 rounded-md border p-3">
                <span className="min-w-0 truncate text-sm sm:text-base">{p.full_name?.trim() || "Öğrenci"}</span>
                {canEdit && (
                  <Button type="button" size="sm" variant="outline" disabled={busyId === p.id} onClick={() => unhide(p)}>
                    <Eye />
                    Geri getir
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <p className="text-muted-foreground flex items-center gap-1 text-xs">
        <ExternalLink className="size-3" />
        Mesajlar WhatsApp&apos;ta hazır açılır, göndermek için sen basarsın. Site kendi başına hiçbir şey göndermez.
      </p>
    </div>
  );
}
