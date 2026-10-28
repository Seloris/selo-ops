-- The desktop links kept so far move to the session links, so a session whose process ended keeps its desktop link
-- (`session` BR-11); origin, job id and Remote Control session stay unknown until a status file names them (BR-25).
INSERT INTO "session_links" ("session_id", "origin", "desktop_session_id")
SELECT "session_id", 'app', "desktop_session_id" FROM "desktop_session_links";
