import assert from "node:assert/strict";
import test from "node:test";
import { isExtensionContextLost } from "../shared/runtimeErrors.ts";

test("a reloaded extension is recognised from the worker error", () => {
  assert.equal(isExtensionContextLost(new Error("Extension context invalidated.")), true);
  assert.equal(isExtensionContextLost(new Error("Could not establish connection. Receiving end does not exist.")), true);
  assert.equal(isExtensionContextLost(new Error("The message port closed before a response was received.")), true);
  assert.equal(isExtensionContextLost("Extension context invalidated."), true);
});

test("ordinary API failures are left for the normal error path", () => {
  assert.equal(isExtensionContextLost(new Error("YouTube returned 403 while reading the channel.")), false);
  assert.equal(isExtensionContextLost(new Error("Enter a valid channel.")), false);
  assert.equal(isExtensionContextLost(new Error("")), false);
  assert.equal(isExtensionContextLost(null), false);
  assert.equal(isExtensionContextLost(undefined), false);
});
