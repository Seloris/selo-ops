-- `bug-monitor` BR-01: the recorded monitor still named as at its launch takes its new name; a name the person gave stays.
UPDATE "session_names" SET "name" = 'bug-monitor'
WHERE "name" = 'Moniteur de bugs'
  AND "session_id" = (SELECT "value"->>'sessionId' FROM "app_settings" WHERE "key" = 'bugMonitorState');
