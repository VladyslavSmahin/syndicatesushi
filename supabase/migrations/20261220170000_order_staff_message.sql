-- Повідомлення про замовлення в робочому чаті Telegram: запамʼятовуємо його номер,
-- щоб оновлювати кнопки статусу під ним, коли статус змінили на дошці.
alter table public.orders add column if not exists staff_msg_id bigint;
comment on column public.orders.staff_msg_id is 'message_id повідомлення про замовлення в робочому чаті Telegram (кнопки статусу). null — не надсилали.';
