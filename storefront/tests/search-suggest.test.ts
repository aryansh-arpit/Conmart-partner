import assert from "node:assert/strict";
import test from "node:test";
import { expandSearchTerms } from "../src/lib/search-suggest";

test("search suggestions expand Hinglish construction words", () => {
  assert.ok(expandSearchTerms("sariya").includes("tmt"));
  assert.ok(expandSearchTerms("sariya").includes("steel"));
  assert.ok(expandSearchTerms("siment").includes("cement"));
  assert.ok(expandSearchTerms("chaukhat").includes("frame"));
  assert.ok(expandSearchTerms("darwaza").includes("door"));
  assert.ok(expandSearchTerms("putty").includes("putty"));
  assert.ok(expandSearchTerms("taar").includes("wire"));
  assert.ok(expandSearchTerms("nal").includes("pipe"));
  assert.ok(expandSearchTerms("rang").includes("paint"));
  assert.deepEqual(expandSearchTerms("  "), []);
  assert.equal(expandSearchTerms("100%_").some((term) => term.includes("%") || term.includes("_")), false);
});
