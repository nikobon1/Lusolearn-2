-- «Разбор» of words that won't stick: a sound-alike hook and the learner's own sentence
alter table public.flashcards add column if not exists memory_aid jsonb;
