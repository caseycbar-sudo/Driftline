import assert from "node:assert/strict";
import test from "node:test";
import { organizationJsonLd, serviceJsonLd, serializeJsonLd } from "../app/seo-schema.ts";
import { SITE_ORIGIN, CONTACT_EMAIL } from "../app/site-config.ts";

const paths = ["/meal-prep", "/private-chef", "/catering"];
test("organization describes the actual service area without a made-up storefront or reviews", () => {
  assert.equal(organizationJsonLd["@type"], "Organization");
  assert.equal(organizationJsonLd["@id"], SITE_ORIGIN + "/#business");
  assert.equal(organizationJsonLd.email, CONTACT_EMAIL);
  assert.deepEqual(organizationJsonLd.areaServed.map(x => x.name), ["Astoria", "Warrenton", "Gearhart", "Seaside", "Cannon Beach"]);
  assert.ok(organizationJsonLd.areaServed.every(x => x.containedInPlace.name === "Oregon"));
  assert.equal(organizationJsonLd.founder.name, "Casey Barella");
  assert.ok(!("address" in organizationJsonLd));
  assert.ok(!("aggregateRating" in organizationJsonLd));
  assert.ok(!("review" in organizationJsonLd));
  assert.ok(!("openingHours" in organizationJsonLd));
});

test("each public service has its own canonical identifier and common provider", () => {
  const records = paths.map(serviceJsonLd);
  assert.equal(new Set(records.map(r => r["@id"])).size, 3);
  for (const [i,record] of records.entries()) {
    assert.equal(record["@type"], "Service");
    assert.equal(record.url, SITE_ORIGIN + paths[i]);
    assert.equal(record["@id"], record.url + "#service");
    assert.equal(record.provider["@id"], organizationJsonLd["@id"]);
    assert.deepEqual(record.areaServed, organizationJsonLd.areaServed);
    assert.ok(!("offers" in record));
    assert.ok(!("review" in record));
    assert.ok(!("aggregateRating" in record));
  }
  assert.match(records[0].description, /actual cost/);
  assert.match(records[1].description, /non-paying guests/);
  assert.match(records[2].description, /eligible before booking/);
});

test("JSON-LD serialization prevents closing its script and preserves exact parsed text", () => {
  const hostile = { text: "</script><script>not markup</script>" };
  const serialized = serializeJsonLd(hostile);
  assert.ok(!serialized.includes("<"));
  assert.deepEqual(JSON.parse(serialized), hostile);
});
