-- LusoLearn: свои ситуации и дополнительные фразы-шаблоны (сгенерированные по запросу) —
-- чтобы они были одинаковыми на телефоне и компьютере.
-- Запустить один раз: Supabase → SQL Editor → вставить → Run. Повторный запуск безопасен.

alter table public.profiles add column if not exists custom_phrases jsonb;

notify pgrst, 'reload schema';
