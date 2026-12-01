-- LusoLearn: язык интерфейса (ru / en) — чтобы он был одинаковым на всех устройствах.
-- Запустить один раз: Supabase → SQL Editor → вставить → Run. Повторный запуск безопасен.

alter table public.profiles add column if not exists ui_language text;

notify pgrst, 'reload schema';
