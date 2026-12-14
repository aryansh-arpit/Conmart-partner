import assert from "node:assert/strict";
import test from "node:test";
import {
  countByCategory,
  emptyQuery,
  facetCounts,
  isListedInCity,
  listedFacetValues,
  type ListingItem,
} from "../src/lib/listing";

function item(partial: Partial<ListingItem> & Pick<ListingItem, "id" | "name">): ListingItem {
  return {
    slug: partial.name.toLowerCase().replace(/\s+/g, "-"),
    brand: "",
    pricePaise: 10000,
    comparePaise: null,
    image: null,
    qty: 1,
    variantId: partial.id,
    listing: "priced",
    featured: false,
    categoryId: 1,
    facets: {},
    ...partial,
  };
}

test("pack facets count each listed product once, using the variant size", () => {
  const raw = [
    item({ id: 1, name: "Tile adhesive 20 kg", facets: { pack: ["20 kg", "30 kg"] } }),
    item({ id: 2, name: "Tile adhesive 30 kg", facets: { pack: ["20 kg", "30 kg"] } }),
    item({ id: 3, name: "Tile adhesive 1 kg", facets: { pack: ["20 kg", "1 kg"] } }),
  ];
  const inflated = facetCounts(raw, emptyQuery(), ["pack"]);
  const inflatedSum = inflated.pack.reduce((sum, row) => sum + row.count, 0);
  assert.equal(inflatedSum, 6);

  const listed = raw.map((row) => ({
    ...row,
    facets: listedFacetValues(row.facets, { size: row.name.match(/\d+\s*kg/i)?.[0] || "", name: row.name }),
  }));
  const counts = facetCounts(listed, emptyQuery(), ["pack"]);
  const sum = counts.pack.reduce((total, row) => total + row.count, 0);
  assert.equal(sum, listed.length);
  assert.deepEqual(
    Object.fromEntries(counts.pack.map((row) => [row.value, row.count])),
    { "20 kg": 1, "30 kg": 1, "1 kg": 1 },
  );
  for (const row of counts.pack) assert.ok(row.count <= listed.length);
});

test("a repeated facet value on one product is not counted twice", () => {
  const counts = facetCounts([item({ id: 1, name: "Bag", facets: { pack: ["20 kg", "20 kg"] } })], emptyQuery(), ["pack"]);
  assert.deepEqual(counts.pack, [{ value: "20 kg", count: 1 }]);
});

test("120 kg does not match a 20 kg variant", () => {
  const facets = listedFacetValues({ pack: ["20 kg", "120 kg"] }, { size: "20 kg", name: "Adhesive 20 kg" });
  assert.deepEqual(facets.pack, ["20 kg"]);
  const larger = listedFacetValues({ pack: ["20 kg", "120 kg"] }, { size: "120 kg", name: "Bulk 120 kg" });
  assert.deepEqual(larger.pack, ["120 kg"]);
});

test("chip counts use the same in-city product set as the list", () => {
  const pool = [
    item({ id: 1, name: "In stock epoxy", categoryId: 10, qty: 4 }),
    item({ id: 2, name: "Same product twice", categoryId: 10, qty: 4 }),
    item({ id: 2, name: "Same product twice", categoryId: 10, qty: 4 }),
    item({ id: 3, name: "Out of stock epoxy", categoryId: 10, qty: 0 }),
    item({ id: 4, name: "Other city custom", categoryId: 11, qty: 0, listing: "custom" }),
    item({ id: 5, name: "Grout", categoryId: 12, qty: 2 }),
  ];
  const listed = pool.filter(isListedInCity);
  const counts = countByCategory(listed);
  assert.equal(counts.get(10), 2);
  assert.equal(counts.get(11), 1);
  assert.equal(counts.get(12), 1);
  const childTotal = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const distinct = new Set(listed.map((row) => row.id));
  assert.equal(childTotal, distinct.size);
  assert.equal(distinct.size, 4);
  assert.equal(isListedInCity({ qty: 0, listing: "priced" }), false);
});
