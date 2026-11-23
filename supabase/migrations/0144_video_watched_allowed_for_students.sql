-- Öğrencinin "videoyu izledim" işareti, koçun atadığı görevlerde veritabanında reddediliyordu.
--
-- Belirti: bir öğrenci koçun atadığı (özellikle video + soru sayısı olan "ikili") görevde videonun yanındaki işareti koyunca
-- "Beklenmeyen bir hata oluştu" çıkıyor, işaret kaydedilmiyor.
--
-- Neden: "izlendi" işareti, görevin video_links jsonb dizisindeki ilgili öğeye {"watched": true} yazar (app/student/actions.ts,
-- setVideoLinkWatched). prevent_student_task_core_tampering() ise koçun atadığı bir görevde video_links alanının HERHANGİ bir
-- şekilde değişmesini yasaklıyor ("Only the assigning coach can change a coach-assigned task's core details"), çünkü bu alan koçun
-- verdiği videoların listesi. Yani listedeki videoları değiştirmek de, izlendi işaretini koymak da aynı kurala takılıyordu; uygulama
-- bu veritabanı hatasını "Beklenmeyen bir hata oluştu"ya çeviriyordu.
--
-- Düzeltme: kural artık video_links'i "watched" anahtarı HARİÇ karşılaştırıyor. Öğrenci hâlâ video eklemek, silmek, sırasını veya
-- adresini/başlığını değiştirmek GİBİ bir şey yapamaz; sadece her videonun izlendi bayrağını açıp kapatabilir. Fonksiyon, 0123 ve 0126
-- gibi, canlı tanımı pg_get_functiondef ile okunup YERİNDE yamalanır (önceki tüm sürümlerin kuralları aynen kalır). Beklenen ifade
-- bulunmazsa hiçbir şey değiştirmeden hata verir; ikinci çalıştırma "zaten yamalı" der.
--
-- Güvenli ve tekrar çalıştırılabilir (idempotent). Geri alma: 0110 / 0126 sürümünün fonksiyon tanımını yeniden çalıştırmak.

create or replace function public.video_links_core(links jsonb)
returns jsonb
language sql
immutable
parallel safe
as $$
  select case
    when jsonb_typeof(links) = 'array' then
      (
        select coalesce(
          jsonb_agg(case when jsonb_typeof(elem) = 'object' then elem - 'watched' else elem end order by ord),
          '[]'::jsonb
        )
        from jsonb_array_elements(links) with ordinality as t(elem, ord)
      )
    else links
  end
$$;

do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.prevent_student_task_core_tampering()'::regprocedure);

  if position('video_links_core' in v_def) > 0 then
    raise notice 'prevent_student_task_core_tampering already ignores the watched flag; left as is.';
    return;
  end if;

  if position('new.video_links is distinct from old.video_links' in v_def) = 0 then
    raise exception 'Unexpected prevent_student_task_core_tampering definition: the video_links comparison was not found; nothing changed.';
  end if;

  execute replace(
    v_def,
    'new.video_links is distinct from old.video_links',
    'public.video_links_core(new.video_links) is distinct from public.video_links_core(old.video_links)'
  );
end;
$$;

notify pgrst, 'reload schema';

-- Doğrulama (çalıştırdıktan sonra): true, true, true, true beklenir.
select
  position('video_links_core' in pg_get_functiondef('public.prevent_student_task_core_tampering()'::regprocedure)) > 0 as trigger_ignores_watched,
  public.video_links_core('[{"url":"a","title":null,"watched":true}]'::jsonb) = '[{"url":"a","title":null}]'::jsonb as watched_is_stripped,
  public.video_links_core('[{"url":"a","watched":true}]'::jsonb) = public.video_links_core('[{"url":"a","watched":false}]'::jsonb) as flag_change_is_not_a_change,
  public.video_links_core('[{"url":"a"}]'::jsonb) <> public.video_links_core('[{"url":"b"}]'::jsonb) as a_different_video_still_is;
