const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { priceLine } = require("../src/pricing");
const { validateSelections } = require("../src/modifiers");

const cafe = { currency: "INR", tax_rate: 0.05 };
const mods = [
  {
    id: "milk",
    name: "Milk",
    required: false,
    max: 1,
    options: [
      { id: "whole", name: "Whole", price: 0 },
      { id: "oat", name: "Oat", price: 20 },
    ],
  },
  { id: "extra-shot", name: "Extra shot", required: false, max: 1, options: [{ id: "yes", name: "Extra shot", price: 30 }] },
  {
    id: "size",
    name: "Size",
    required: true,
    max: 1,
    options: [
      { id: "s", name: "Small", price: 0 },
      { id: "l", name: "Large", price: 40 },
    ],
  },
  {
    id: "toppings",
    name: "Toppings",
    required: false,
    max: 2,
    options: [
      { id: "a", name: "A", price: 10 },
      { id: "b", name: "B", price: 10 },
      { id: "c", name: "C", price: 10 },
    ],
  },
];
const item = { id: "latte", name: "Latte", price: 150, modifiers: JSON.stringify(mods) };

describe("option rules", () => {
  it("charges no extra shot when the guest doesn't pick one", () => {
    const line = priceLine(item, { itemId: "latte", qty: 1, selections: [{ groupId: "size", optionId: "s" }] }, cafe);
    assert.equal(line.unitPrice, 150);
    assert.equal(line.extraShot, undefined);
  });

  it("charges the extra shot only when picked", () => {
    const line = priceLine(
      item,
      { itemId: "latte", qty: 1, selections: [{ groupId: "size", optionId: "s" }, { groupId: "extra-shot", optionId: "yes" }] },
      cafe
    );
    assert.equal(line.unitPrice, 180);
  });

  it("counts a repeated pick once", () => {
    const line = priceLine(
      item,
      {
        itemId: "latte",
        qty: 1,
        selections: [
          { groupId: "size", optionId: "l" },
          { groupId: "extra-shot", optionId: "yes" },
          { groupId: "extra-shot", optionId: "yes" },
        ],
      },
      cafe
    );
    assert.equal(line.unitPrice, 220);
  });

  it("rejects two picks in a pick-one group", () => {
    assert.throws(
      () =>
        priceLine(
          item,
          { itemId: "latte", qty: 1, selections: [{ groupId: "size", optionId: "s" }, { groupId: "size", optionId: "l" }] },
          cafe
        ),
      (e) => e.code === "OPTION_RULES" && /at most 1/.test(e.message)
    );
  });

  it("rejects a missing required group", () => {
    assert.throws(
      () => priceLine(item, { itemId: "latte", qty: 1, selections: [{ groupId: "milk", optionId: "oat" }] }, cafe),
      (e) => e.code === "OPTION_RULES" && /choose size/i.test(e.message)
    );
  });

  it("allows up to max in a multi-pick group and ignores unknown options", () => {
    const r = validateSelections(mods, [
      { groupId: "size", optionId: "s" },
      { groupId: "toppings", optionId: "a" },
      { groupId: "toppings", optionId: "b" },
      { groupId: "toppings", optionId: "zzz" },
      { groupId: "nope", optionId: "a" },
    ]);
    assert.equal(r.error, undefined);
    assert.equal(r.selections.length, 3);
    const over = validateSelections(mods, [
      { groupId: "size", optionId: "s" },
      { groupId: "toppings", optionId: "a" },
      { groupId: "toppings", optionId: "b" },
      { groupId: "toppings", optionId: "c" },
    ]);
    assert.match(over.error, /at most 2/);
  });
});
