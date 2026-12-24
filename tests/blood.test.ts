import assert from "node:assert/strict";
import { test } from "node:test";
import { donorsFor, eligibility, firstCall, GROUPS, rankDonors, type Candidate, type Group } from "../lib/blood";

test("red cell compatibility matches the standard chart", () => {
  const chart: Record<Group, Group[]> = {
    "O-": ["O-"],
    "O+": ["O-", "O+"],
    "A-": ["O-", "A-"],
    "A+": ["O-", "O+", "A-", "A+"],
    "B-": ["O-", "B-"],
    "B+": ["O-", "O+", "B-", "B+"],
    "AB-": ["O-", "A-", "B-", "AB-"],
    "AB+": [...GROUPS],
  };
  for (const g of GROUPS) assert.deepEqual(donorsFor(g), chart[g], g);
});

test("plasma runs the other way and ignores Rh", () => {
  const groups = (p: Group) => [...new Set(donorsFor(p, "plasma").map((g) => g.slice(0, -1)))].sort();
  assert.deepEqual(groups("O-"), ["A", "AB", "B", "O"]);
  assert.deepEqual(groups("A+"), ["A", "AB"]);
  assert.deepEqual(groups("B-"), ["AB", "B"]);
  assert.deepEqual(groups("AB+"), ["AB"]);
});

test("platelets need a matching Rh for Rh negative patients", () => {
  assert.deepEqual(donorsFor("A-", "platelets"), ["O-", "A-", "B-"]);
  assert.deepEqual(donorsFor("AB+", "platelets"), [...GROUPS]);
});

const person = { gender: "male" as const, dob: "1995-06-15", weight_kg: 70, last_donation: null, last_apheresis: null };

test("eligibility follows age, weight and rest rules at their edges", () => {
  const on = "2026-06-15";
  assert.equal(eligibility(person, "blood", on).ok, true);
  assert.equal(eligibility({ ...person, dob: "2008-06-15" }, "blood", on).ok, true);
  assert.equal(eligibility({ ...person, dob: "2008-06-16" }, "blood", on).ok, false);
  assert.equal(eligibility({ ...person, dob: "1960-06-16" }, "blood", on).ok, true);
  assert.equal(eligibility({ ...person, dob: "1960-06-15" }, "blood", on).ok, false);
  assert.equal(eligibility({ ...person, weight_kg: 49 }, "blood", on).ok, false);
  // 84 days for men, 112 for women
  assert.equal(eligibility({ ...person, last_donation: "2026-03-23" }, "blood", on).ok, true);
  assert.equal(eligibility({ ...person, last_donation: "2026-03-24" }, "blood", on).nextDate, "2026-06-16");
  assert.equal(eligibility({ ...person, gender: "female", last_donation: "2026-03-23" }, "blood", on).ok, false);
  assert.equal(eligibility({ ...person, gender: "female", last_donation: "2026-02-23" }, "blood", on).ok, true);
});

test("platelets and blood keep separate rest periods", () => {
  const on = "2026-06-15";
  const both = { ...person, last_donation: "2026-05-01", last_apheresis: "2026-05-18" };
  assert.equal(eligibility(both, "platelets", on).ok, true);
  // Giving platelets must not shorten the wait after whole blood.
  assert.equal(eligibility(both, "blood", on).nextDate, "2026-07-24");
  assert.equal(eligibility({ ...both, last_apheresis: "2026-05-19" }, "plasma", on).nextDate, "2026-06-16");
});

const donor = (user_id: number, blood_group: Group, last_donation: string | null = null): Candidate =>
  ({ ...person, user_id, blood_group, last_donation });

test("ranking puts exact matches first and protects O-", () => {
  const ranked = rankDonors(
    [donor(1, "O-"), donor(2, "O+"), donor(3, "B+", "2026-01-01"), donor(4, "B+"), donor(5, "A+")], "B+", "blood", "2026-06-15");
  assert.deepEqual(ranked.map((d) => d.user_id), [4, 3, 2, 1]);
});

test("the first call is limited unless the case is critical", () => {
  const ranked = [donor(1, "B+"), ...Array.from({ length: 9 }, (_, i) => donor(i + 2, "O+"))];
  assert.equal(firstCall(ranked, "B+", "urgent", 1).length, 3);
  assert.equal(firstCall(ranked, "B+", "critical", 1).length, 10);
});
