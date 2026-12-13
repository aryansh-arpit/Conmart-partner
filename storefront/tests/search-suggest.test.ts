import assert from "node:assert/strict";
import test from "node:test";
import { expandSearchTerms, termHits } from "../src/lib/search-suggest";

test("search suggestions expand Hinglish construction words", () => {
  assert.ok(expandSearchTerms("sariya").includes("tmt"));
  assert.ok(expandSearchTerms("sariya").includes("rebar"));
  assert.equal(expandSearchTerms("sariya").includes("steel"), false);
  assert.ok(expandSearchTerms("siment").includes("cement"));
  assert.ok(expandSearchTerms("chaukhat").includes("frame"));
  assert.ok(expandSearchTerms("darwaza").includes("door"));
  assert.ok(expandSearchTerms("putty").includes("putty"));
  assert.ok(expandSearchTerms("taar").includes("wire"));
  assert.ok(expandSearchTerms("nal").includes("pipe"));
  assert.ok(expandSearchTerms("rang").includes("paint"));
  assert.deepEqual(expandSearchTerms("  "), []);
  assert.equal(expandSearchTerms("100%_").some((term) => term.includes("%") || term.includes("_")), false);
  assert.equal(termHits("Futura PTMT Connection Pipe", "tmt", true), false);
  assert.equal(termHits("Fe 500D TMT bar 12mm", "tmt", true), true);
  assert.equal(termHits("TMT-500 rebar", "tmt", true), true);
  assert.equal(termHits("stainless steel lock", "steel", false), true);
});
