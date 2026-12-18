// Ready-made message drafts for the coach's Check List (app/coach/checklist): short, spoken-style Turkish, the way she writes to her students
// ("Ayşe nerelerdesin canım, birkaç gündür sesin çıkmıyor"), not the polished wording of a form letter. Several wordings of each situation, so
// the same student is not sent the same sentence twice and the coach can pick the one that suits. The coach edits the draft before sending;
// nothing here is ever sent by the site. No AI is involved -- these are plain templates filled with the student's name and the facts.
//
// Turkish case endings are deliberately never attached to a name or a number ("Ayşe'nin", "%42'si"): which ending is right depends on the
// vowels, and a wrong one reads like a machine wrote it. The sentences are built so the name stands alone.

export type MessageReason = "inactive" | "unmarked" | "missingTasks" | "analysis" | "lowPerformance" | "reportCard";

// Who the draft is written to. Only the report card goes to the parent; every other situation is about the student's own work.
export type MessageRecipient = "student" | "parent";

export function recipientFor(reason: MessageReason): MessageRecipient {
  return reason === "reportCard" ? "parent" : "student";
}

export type MessageFacts = {
  studentName: string | null;
  parentName: string | null;
  // Titles of the exams the message is about (exams awaiting analysis).
  items?: string[];
  // Unticked / unfinished tasks: how many and in which subjects. The message gives the number and the subjects, not every task.
  count?: number;
  subjects?: string[];
  // Last week's completion, 0-100 (lowPerformance).
  completionPct?: number;
};

const MAX_LISTED = 5;

// "Ayşe Nur Yılmaz" -> "Ayşe" (the way the coach addresses the student).
export function firstName(fullName: string | null | undefined, fallback = "Öğrencim"): string {
  const first = fullName?.trim().split(/\s+/)[0];
  return first || fallback;
}

function listItems(items: string[] | undefined): string {
  const list = (items ?? []).filter((t) => t.trim() !== "");
  if (list.length === 0) return "";
  const shown = list.slice(0, MAX_LISTED).join(", ");
  return list.length > MAX_LISTED ? `${shown} ve ${list.length - MAX_LISTED} tane daha` : shown;
}

// "Matematik", "Matematik ve Fen Bilimleri", "Matematik, Fen Bilimleri ve Türkçe"; "" when no subject is known.
function joinSubjects(subjects: string[] | undefined): string {
  const list = (subjects ?? []).filter((s) => s.trim() !== "");
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} ve ${list[list.length - 1]}`;
}

// "3 görevin" (the student's own tasks); a count that was not given reads "görevlerin".
function taskCount(f: MessageFacts): string {
  return f.count && f.count > 0 ? `${f.count} görevin` : "görevlerin";
}

// " (Matematik ve Fen Bilimleri)" after the number, nothing when the subjects are not known.
function inSubjects(f: MessageFacts): string {
  const subjects = joinSubjects(f.subjects);
  return subjects ? ` (${subjects})` : "";
}

// "Matematik ve Fen Bilimleri derslerin", or just "derslerin" when the subjects are not known.
function weekSubjects(f: MessageFacts): string {
  const subjects = joinSubjects(f.subjects);
  return subjects ? `${subjects} derslerin` : "derslerin";
}

// "Matematik ve Fen Bilimleri tarafında " in front of a number, nothing when the subjects are not known.
function onSubjects(f: MessageFacts): string {
  const subjects = joinSubjects(f.subjects);
  return subjects ? `${subjects} tarafında ` : "";
}

// "Matematik ve Fen Bilimleri tarafı", or "dersler" when the subjects are not known.
function subjectsSide(f: MessageFacts): string {
  const subjects = joinSubjects(f.subjects);
  return subjects ? `${subjects} tarafı` : "dersler";
}

const greeting = (f: MessageFacts) => `${f.parentName?.trim() ? `${f.parentName.trim()} merhabalar` : "Merhabalar"} 🌸`;

type Builder = (f: MessageFacts) => string;

// Each reason has several wordings; the first one is the default, the coach can cycle to the others. Tasks are counted, not listed one by one
// (a list of titles reads like a report); a few wordings ask how the week went, the way she would ask on the phone.
const TEMPLATES: Record<MessageReason, Builder[]> = {
  inactive: [
    (f) => `${firstName(f.studentName)} nerelerdesin canım, birkaç gündür sesin çıkmıyor.`,
    (f) => `${firstName(f.studentName)} naber, son günlerde görevlerinde hiç hareket göremedim. Bir sıkıntı mı var?`,
    (f) => `${firstName(f.studentName)} ortalıkta yoksun bu aralar. Yarın programa dönüyoruz değil mi?`,
    (f) => `${firstName(f.studentName)} nasılsın, birkaç gündür seni sistemde göremiyorum. Bir yazsana.`,
    (f) => `${firstName(f.studentName)} canım ne oldu, birkaç gündür hiç hareket yok. Bugün konuşalım mı?`,
    (f) => `${firstName(f.studentName)} haber alamayınca merak ettim, her şey yolunda mı?`,
  ],
  unmarked: [
    (f) => `${firstName(f.studentName)} ${taskCount(f)} işaretsiz kalmış${inSubjects(f)}. Yaptıysan işaretle canım, yapmadıysan da nedenini yaz bana.`,
    (f) => `${firstName(f.studentName)} selam, bu hafta ${weekSubjects(f)} yoğun muydu, seni yordu mu, nasıl geçti? ${taskCount(f)} de işaretsiz görünüyor, bir bakar mısın?`,
    (f) => `${firstName(f.studentName)} işaretlemeyi unutmuşsun galiba, ${taskCount(f)} açık görünüyor. Bir bakıp işaretler misin?`,
    (f) => `${firstName(f.studentName)} canım, ${taskCount(f)} işaretsiz${inSubjects(f)}. Yaptıysan işaretle ki ben de takip edebileyim.`,
    (f) => `${firstName(f.studentName)} bu hafta nasıl gidiyor, ${subjectsSide(f)} seni yordu mu? ${taskCount(f)} işaretsiz kalmış.`,
    (f) => `${firstName(f.studentName)} işaretlenmemiş ${taskCount(f)} var${inSubjects(f)}. Yapmadıysan da sorun değil, söyle yeter, nedenini bilmem lazım.`,
  ],
  missingTasks: [
    (f) => `${firstName(f.studentName)}, ${taskCount(f)} tamamlanmamış görünüyor${inSubjects(f)}. Bugün hangilerini yetiştirebiliriz, yaz bana.`,
    (f) => `${firstName(f.studentName)} selam, bu hafta ${weekSubjects(f)} yoğun muydu, yordu mu seni, nasıl geçti? ${taskCount(f)} açık kalmış, takıldığın yer varsa konuşalım.`,
    (f) => `${firstName(f.studentName)} canım, ${taskCount(f)} açık kalmış. Bir bakalım mı beraber?`,
    (f) => `${firstName(f.studentName)} ${onSubjects(f)}${taskCount(f)} eksik. Bugün hangisini yetiştirebilirsin?`,
    (f) => `${firstName(f.studentName)} hafta nasıl geçti, çok mu yoğundu? ${taskCount(f)} tamamlanmamış, yetişemediysen söyle planı değiştirelim.`,
    (f) => `${firstName(f.studentName)}, ${taskCount(f)} bekliyor. Bugün bir kısmını bitirsek iyi olur, ne dersin?`,
  ],
  analysis: [
    (f) => `${firstName(f.studentName)}, analizini yapmadığın denemeler var: ${listItems(f.items)}. Bugün bir bakalım mı?`,
    (f) => `${firstName(f.studentName)} analiz bekleyen denemelerin var: ${listItems(f.items)}. Ne zaman yaparsın, yaz bana.`,
    (f) => `${firstName(f.studentName)} canım, çözüp bıraktığın denemeler duruyor (${listItems(f.items)}). Analiz yapılmayınca deneme boşa gidiyor, bugün halledelim.`,
    (f) => `${firstName(f.studentName)} deneme analizlerin bekliyor (${listItems(f.items)}). Akşama kadar yapabilir misin?`,
    (f) => `${firstName(f.studentName)}, ${listItems(f.items)} analizsiz kalmış. Bugün bitirelim mi?`,
  ],
  lowPerformance: [
    (f) => `${firstName(f.studentName)}, geçen hafta tamamlama oranın %${Math.round(f.completionPct ?? 0)} olmuş. Ne oldu, zorlandın mı?`,
    (f) => `${firstName(f.studentName)} nasılsın, geçen hafta pek yetişememişsin (%${Math.round(f.completionPct ?? 0)}). Bu hafta neyi değiştirelim, konuşalım mı?`,
    (f) => `${firstName(f.studentName)} canım geçen hafta zor geçti galiba, %${Math.round(f.completionPct ?? 0)}. Neden oldu, bir anlat bana.`,
    (f) => `${firstName(f.studentName)} geçen haftadan %${Math.round(f.completionPct ?? 0)} kalmış, bu hafta daha iyisini yaparız. Seni en çok ne yordu?`,
    (f) => `${firstName(f.studentName)}, geçen haftanın oranı %${Math.round(f.completionPct ?? 0)}. Programı biraz hafifletmem gerekiyor mu, ne dersin?`,
  ],
  reportCard: [
    (f) =>
      [
        greeting(f),
        `${firstName(f.studentName, "Öğrencimiz")} için sistemdeki işaretlemelere göre çıkardığımız karne bu şekilde 🫶`,
        "Zaman zaman işaretlemeyi unuttuğumuz yerler olduğu için aslında görüldüğünden daha fazla emek barındırdığını söyleyebilirim. Siteyi daha aktif kullandıkça karnedeki sayılar daha doğruyu yansıtacak.",
        "Kafanıza takılan ya da karne görmek istediğiniz ekstra bir şey olursa sormaktan ve söylemekten çekinmeyin 🙏",
        "Sistemde de bu karneye sol menüdeki karneler kısmından erişebilirsiniz.",
        "İyi günler diliyorum 🌸",
      ].join("\n"),
    (f) =>
      [
        greeting(f),
        `${firstName(f.studentName, "Öğrencimiz")} için hazırladığımız karneyi iletiyorum, sistemde de karneler kısmından görebilirsiniz.`,
        "Görüşmek veya sormak istediğiniz bir şey olursa lütfen yazın 🙏",
      ].join("\n"),
    (f) =>
      [
        greeting(f),
        `${firstName(f.studentName, "Öğrencimiz")} için bu ayın karnesi hazır, size iletiyorum.`,
        "Merak ettiğiniz ya da kısaca konuşmak istediğiniz bir şey olursa haber verin, müsait olduğunuzda konuşuruz 🙏",
      ].join("\n"),
  ],
};

export function variantCount(reason: MessageReason): number {
  return TEMPLATES[reason].length;
}

// The draft for a situation. `variant` picks the wording (any whole number; it wraps around).
export function draftMessage(reason: MessageReason, facts: MessageFacts, variant = 0): string {
  const builders = TEMPLATES[reason];
  const index = ((Math.trunc(variant) % builders.length) + builders.length) % builders.length;
  return builders[index](facts);
}

// A stable starting wording per student and day, so two students do not get the same sentence and a student's draft does not change
// every time the page is reloaded.
export function startingVariant(studentId: string, today: string): number {
  let hash = 0;
  for (const ch of `${studentId}|${today}`) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % 1000;
}
