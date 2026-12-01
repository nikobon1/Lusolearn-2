-- LusoLearn: язык карточек в общей базе слов (ru — для русскоязычных, en — для англоязычных),
-- чтобы англоязычный пользователь не получал русские переводы и объяснения.
-- Запустить один раз: Supabase → SQL Editor → вставить → Run. Повторный запуск безопасен.

alter table public.word_entries add column if not exists lang text not null default 'ru';
create index if not exists word_entries_term_lang_idx on public.word_entries (term_key, lang);

notify pgrst, 'reload schema';
