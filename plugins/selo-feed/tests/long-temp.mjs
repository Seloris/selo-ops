// Imported first by every test that writes in the temp folder: Windows may give it in its 8.3 short form
// (`JOHNDO~1`) while git answers with the long one, and the two never compare equal. The processes a test starts
// inherit it.
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";

process.env.TEMP = process.env.TMP = realpathSync.native(tmpdir());
