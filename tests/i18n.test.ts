import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { translatorFor } from "../lib/i18n";
import { say } from "../lib/i18n/translate";
import { UR } from "../lib/i18n/ur";
import { UR_PAGES } from "../lib/i18n/ur-pages";

const t = translatorFor("ur");
const bare = (s: string) => s.replace(/[\u200E\u2066\u2069]/g, "");

test("every Urdu text keeps the gaps of its English text", () => {
  const gaps = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const [key, value] of [...Object.entries(UR), ...Object.entries(UR_PAGES)]) {
    assert.deepEqual(gaps(value), gaps(key), key);
    assert.doesNotMatch(key, /[.?]$/, "the translator adds the last mark itself");
  }
  assert.deepEqual(Object.keys(UR).filter((key) => key in UR_PAGES), []);
});

test("alerts are translated around names, amounts and dates", () => {
  assert.equal(bare(t("Critical: O+ blood needed at City Hospital. You can help.")), "انتہائی فوری: City Hospital میں O+ خون کی ضرورت ہے۔ آپ مدد کر سکتے ہیں۔");
  assert.equal(t("2 units of 5 units secured for Ali Raza."), "Ali Raza کے لیے 5 یونٹ میں سے 2 یونٹ پورے ہو گئے۔");
  assert.equal(t("1 of 3 units"), "3 یونٹ میں سے 1");
  assert.equal(t("Needed by 5 Jan 2027"), "5 جنوری 2027 تک چاہیے");
  assert.equal(t("Karachi, Pakistan"), "Karachi، پاکستان");
});

test("what people typed themselves is left alone", () => {
  for (const text of ["Surgery ward, bed 14.", "Dr. Sana Iqbal", "Paracetamol drip, 1 g"]) assert.equal(t(text), text);
  assert.equal(translatorFor("en")("Log in"), "Log in");
});

test("blood groups and phone numbers keep their order from right to left", () => {
  assert.equal(t("O+"), "O+\u200E");
  assert.equal(t("+92 300 1234567"), "\u2066+92 300 1234567\u2069");
  assert.equal(t(t("O+")), t("O+"));
});

test("a sentence with a link inside is translated as one sentence", () => {
  const line = h("p", null, "You can also ", h("a", { href: "/doctors" }, "search by doctor"), ".");
  assert.equal(renderToStaticMarkup(say(line, t)), "<p>آپ <a href=\"/doctors\">ڈاکٹر کے نام سے بھی تلاش کر سکتے ہیں</a>۔</p>");
  const kept = h(Fragment, null, h("b", { translate: "no" }, "Log in"), h("input", { name: "Name", placeholder: "Name" }));
  assert.equal(renderToStaticMarkup(say(kept, t)), "<b translate=\"no\">Log in</b><input placeholder=\"نام\" name=\"Name\"/>");
});
