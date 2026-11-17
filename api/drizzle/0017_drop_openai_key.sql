-- `settings` BR-07: dictation runs on this machine now; the OpenAI key saved before outlives it nowhere.
DELETE FROM "app_settings" WHERE "key" = 'openaiKey';
