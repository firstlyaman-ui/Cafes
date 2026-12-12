import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildGuestUrl,
  buildGuestPath,
  parseGuestPath,
  padTable,
} from "../dist/index.js";

describe("padTable", () => {
  it("pads numeric tables", () => {
    assert.equal(padTable(4), "04");
    assert.equal(padTable("7"), "07");
    assert.equal(padTable("12"), "12");
  });
});

describe("buildGuestUrl", () => {
  it("builds CafeQR guest URLs", () => {
    assert.equal(
      buildGuestUrl({
        customerOrigin: "https://cafeqred.vercel.app",
        slug: "velvet-bean",
        table: 4,
      }),
      "https://cafeqred.vercel.app/c/velvet-bean/t/04",
    );
  });

  it("strips trailing slash on origin", () => {
    assert.equal(
      buildGuestUrl({
        customerOrigin: "https://example.com/",
        slug: "spice-lane",
        table: "3",
      }),
      "https://example.com/c/spice-lane/t/03",
    );
  });

  it("rejects empty origin", () => {
    assert.throws(() =>
      buildGuestUrl({ customerOrigin: "", slug: "x", table: 1 }),
    );
  });
});

describe("buildGuestPath", () => {
  it("returns pathname only", () => {
    assert.equal(buildGuestPath("velvet-bean", 4), "/c/velvet-bean/t/04");
  });
});

describe("parseGuestPath", () => {
  it("parses guest paths", () => {
    assert.deepEqual(parseGuestPath("/c/velvet-bean/t/04"), {
      slug: "velvet-bean",
      table: "04",
    });
  });

  it("parses full URLs", () => {
    assert.deepEqual(
      parseGuestPath("https://cafeqred.vercel.app/c/spice-lane/t/3"),
      { slug: "spice-lane", table: "03" },
    );
  });

  it("returns null for non-guest paths", () => {
    assert.equal(parseGuestPath("/owner"), null);
    assert.equal(parseGuestPath("/t/04"), null);
  });
});
