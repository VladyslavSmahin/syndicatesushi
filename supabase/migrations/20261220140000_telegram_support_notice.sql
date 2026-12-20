-- Бот: коли клієнту востаннє надсилали автовідповідь «передали, співробітник відповість»
-- (щоб не повторювати її на кожне повідомлення — не частіше ніж раз на 3 години).
-- Застосовувати через session pooler: node scripts/apply_migration.mjs <файл> --commit
alter table public.telegram_clients add column if not exists support_notice_at timestamptz;
comment on column public.telegram_clients.support_notice_at is 'Коли бот востаннє надіслав клієнту автовідповідь на звернення в підтримку.';
