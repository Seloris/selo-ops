-- The « Vérificateur » worker is gone: its queue and its switch outlive it nowhere.
DELETE FROM "app_settings" WHERE "key" IN ('worker', 'workerCheck');
