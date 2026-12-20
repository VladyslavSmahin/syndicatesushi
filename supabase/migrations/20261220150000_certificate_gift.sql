-- Сертифікат можна подарувати іншому зареєстрованому клієнту (за номером телефону).
-- Передає /api/certificate/gift (service role): customer_id стає новим власником.
-- gifted_from / gifted_at — хто й коли подарував (для напису «Вам подарували» і для розбору спорів).
-- Застосовувати через session pooler: node scripts/apply_migration.mjs <файл> --commit
alter table public.customer_certificates
  add column if not exists gifted_from uuid references public.customers(id) on delete set null,
  add column if not exists gifted_at   timestamptz;
comment on column public.customer_certificates.gifted_from is 'Клієнт, який подарував сертифікат поточному власнику (null — отримано за запрошеного друга).';
