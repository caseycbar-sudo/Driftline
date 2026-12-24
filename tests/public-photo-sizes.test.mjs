import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { STATIC_PHOTO_DIMENSIONS, staticPhotoSource } from "../app/public-photo-sizes.ts";

/** Read the actual WebP canvas dimensions from the standard RIFF chunks. */
function imageDimensions(path) {
  const bytes = readFileSync(new URL("../public" + path, import.meta.url));
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF", path);
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP", path);
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8X") return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (chunk === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  assert.equal(chunk, "VP8 ", path);
  assert.deepEqual([...bytes.subarray(23, 26)], [0x9d, 0x01, 0x2a], path);
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
}

test("public mosaic and strip responsive image descriptors reflect actual file dimensions", () => {
  for (const [path, [full, small]] of Object.entries(STATIC_PHOTO_DIMENSIONS)) {
    const smallPath = path.replace(/\.webp$/, "-sm.webp");
    assert.deepEqual(imageDimensions(path), full, path);
    assert.deepEqual(imageDimensions(smallPath), small, smallPath);
    assert.deepEqual(staticPhotoSource(path), {
      src: smallPath, srcSet: `${smallPath} ${small[0]}w, ${path} ${full[0]}w`, width: full[0], height: full[1],
    });
  }
});

test("dynamic upload or unknown photos cannot advertise fabricated static dimensions", () => {
  assert.equal(staticPhotoSource("/api/dish-photo/example.jpg"), undefined);
  assert.equal(staticPhotoSource("/gallery/new.webp"), undefined);
});
