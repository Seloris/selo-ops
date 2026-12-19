import { test } from "node:test";
import assert from "node:assert/strict";
import { shapes } from "../scripts/footer.mjs";
import { CASES } from "./fixtures/footer-cases.mjs";

for (const c of CASES) {
  test(`footer: ${c.name}`, () => {
    const { done, commit, status } = shapes(c.message);
    assert.deepEqual({ done, commit, status }, { done: c.done, commit: c.commit, status: c.status });
  });
}

test("footer: body is the text before the footer or the commit, code blocks left out", () => {
  assert.deepEqual(shapes("A\n```\nB?\n```\nC\n---\n## ✅ JOB DONE\n> x").body, ["A", "C"]);
  assert.deepEqual(shapes("Ask?\n```\nfix(a): b\n```").body, ["Ask?"]);
});
