-- Банер → товар: клік по банеру на головній кладе привʼязаний товар у кошик.
-- Товар може бути прихований з меню (show_in_menu = false) — напр. акційний сет, що існує лише для банера.
-- Товар видалили — привʼязка знімається, банер лишається просто картинкою.
-- Застосовувати через SQL Editor / session pooler (db push у проєкті не використовується, див. STATUS.md).
alter table public.banners
  add column if not exists product_id uuid references public.products(id) on delete set null;

comment on column public.banners.product_id is 'Товар, який клік по банеру додає в кошик (null — банер без дії).';

notify pgrst, 'reload schema';
