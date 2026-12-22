import assert from "node:assert/strict";
import test from "node:test";
import { startBuiltWorker } from "./worker-harness.mjs";

test("production build does not expose the local pricing preview", async () => {
  const worker = await startBuiltWorker();
  try {
    const response = await worker.fetch("/meal-prep/pricing-preview");
    assert.equal(response.status, 404);
  } finally {
    await worker.dispose();
  }
});
