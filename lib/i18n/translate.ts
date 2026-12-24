// Turns finished English text into another language. The English text itself is the key, so pages,
// error messages and alerts stay readable in the code. A key can have gaps: "Call token {n}".
import { Children, cloneElement, isValidElement, type ReactNode } from "react";

export type Lang = "en" | "ur";
export const isLang = (v: unknown): v is Lang => v === "en" || v === "ur";
export type Words = Record<string, string>;
export type Translate = (text: string) => string;

const MONTHS: Words = {
  Jan: "جنوری", Feb: "فروری", Mar: "مارچ", Apr: "اپریل", May: "مئی", Jun: "جون",
  Jul: "جولائی", Aug: "اگست", Sept: "ستمبر", Oct: "اکتوبر", Nov: "نومبر", Dec: "دسمبر",
};
const DATE = /^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Oct|Nov|Dec)( \d{4})?$/;
/** Where a longer text may be cut, so that each part is looked up by itself. */
const SENTENCES = /(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|St)\.)(?<=[.?!]) /;
const JOINS: [RegExp, string][] = [[/ · /, " · "], [/, /, "، "]];

/** Gaps that hold only a number, a time or a blood group. Every other gap can hold any text. */
const GAPS: Words = { "{n}": "([\\d,.]+)", "{time}": "(\\d+:\\d+)", "{from}": "(\\d+:\\d+)", "{group}": "((?:AB|A|B|O)[+-]?)" };
/** How much of a key is fixed text. A gap that holds only a number counts for a little. */
const fixed = (key: string) => key.replace(/\{\w+\}/g, (gap) => (GAPS[gap] ? "." : "")).length;
const STOPS: Words = { ".": "۔", "?": "؟" };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Keeps "O+" and "+92 300 1234567" in their own order inside a line that runs from right to left. */
const steady = (text: string) => text
  .replace(/\b(AB|A|B|O)([+-])(?![\w\u200E])/g, "$1$2\u200E")
  .replace(/(?<!\u2066)\+\d[\d ()-]{5,}\d/g, "\u2066$&\u2069");

export function translator(words: Words): Translate {
  // Longest first, so that the most exact pattern wins.
  const patterns = Object.entries(words).filter(([k]) => /\{\w+\}/.test(k)).sort((a, b) => fixed(b[0]) - fixed(a[0])).map(([key, value]) => {
    const names: string[] = [];
    const source = key.split(/(\{\w+\})/).map((part) => {
      if (!/^\{\w+\}$/.test(part)) return escape(part);
      names.push(part);
      return GAPS[part] ?? "(.+?)";
    }).join("");
    return { find: new RegExp(`^${source}$`, "s"), names, value };
  });
  const known = new Map<string, string>();

  function look(text: string): string | undefined {
    const capital = text[0].toUpperCase() + text.slice(1); // "blood" and "Blood" are the same word
    for (const key of [text, capital]) if (Object.hasOwn(words, key)) return words[key];
    const date = DATE.exec(text);
    if (date) return `${date[1]} ${MONTHS[date[2]]}${date[3] ?? ""}`;
    const sentences = text.split(SENTENCES);
    if (sentences.length > 1) return sentences.map(t).join(" ");
    const end = /^(.+)([.:?!])$/s.exec(text);
    // Someone's own English words stay as they typed them.
    if (end) return t(end[1]) === end[1] ? undefined : t(end[1]) + (STOPS[end[2]] ?? end[2]);
    // "{1} They name the patient": the element in front, such as a bold word, is not part of the sentence.
    const lead = /^(\{\d+\},? )(.+)$/s.exec(text);
    if (lead) return lead[1] + t(lead[2]);
    for (const { find, names, value } of patterns) {
      const m = find.exec(text);
      if (m) return names.reduce((out, name, i) => out.replace(name, () => t(m[i + 1])), value);
    }
    for (const [join, mark] of JOINS) {
      const parts = text.split(join);
      if (parts.length === 1) continue;
      const done = parts.map(t);
      if (parts.some((p, i) => p !== done[i])) return done.join(mark);
    }
  }

  function t(text: string): string {
    const [, before, middle, after] = /^(\s*)(.*?)(\s*)$/s.exec(text)!;
    if (!/[A-Za-z]/.test(middle)) return steady(text);
    let found = known.get(middle);
    if (found === undefined) {
      found = steady(look(middle) ?? middle);
      if (known.size > 5000) known.clear(); // names and places pass through here too
      known.set(middle, found);
    }
    return before + found + after;
  }
  return t;
}

/** Props that people read or hear. Everything else, such as a name or a link, is left alone. */
const READ = ["label", "hint", "legend", "placeholder", "title", "alt", "confirm", "note", "text", "what", "aria-label"];
const CHOICES = ["options", "items", "countries", "currencies", "hospitals"];

/**
 * Translates everything readable in a piece of a page. Text with elements inside is looked up as one
 * sentence with numbered gaps, "Ask {1} first", because another language may need another order.
 */
export function say(node: ReactNode, t: Translate): ReactNode {
  if (typeof node === "string") return t(node);
  if (Array.isArray(node)) return node.map((n) => say(n, t));
  if (!isValidElement<Record<string, unknown>>(node)) return node;
  if (node.props.translate === "no") return node;
  const props: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(node.props)) {
    if (name === "children") continue;
    if (READ.includes(name) && typeof value === "string") props[name] = t(value);
    // Choices are [value, text], menu items are [link, text], and tiles have a label.
    else if (CHOICES.includes(name) && Array.isArray(value))
      props[name] = value.map((v) => Array.isArray(v) ? [v[0], typeof v[1] === "string" ? t(v[1]) : v[1]]
        : v && typeof v === "object" && "label" in v ? { ...v, label: t(String(v.label)), value: typeof v.value === "string" ? t(v.value) : v.value } : v);
  }
  if (node.type === "style" || node.type === "script") return node;
  const children = node.props.children as ReactNode;
  if (children === undefined || typeof children === "function") return cloneElement(node, props);
  return Array.isArray(children) ? cloneElement(node, props, ...sentence(children, t)) : cloneElement(node, props, say(children, t));
}

const isText = (n: ReactNode) => typeof n === "string" || typeof n === "number";
const skipped = (n: ReactNode) => n === null || n === undefined || typeof n === "boolean";

/** Children that stand side by side. Runs of text and inline elements become one sentence. */
function sentence(children: ReactNode[], t: Translate): ReactNode[] {
  const br = children.findIndex((n) => isValidElement(n) && n.type === "br");
  if (br >= 0) return [...sentence(children.slice(0, br), t), children[br], ...sentence(children.slice(br + 1), t)];
  if (!children.some((n) => typeof n === "string" && /[A-Za-z]/.test(n))) return children.map((n) => say(n, t));
  const parts: ReactNode[] = [];
  let key = "";
  for (const child of children) {
    if (isText(child)) key += String(child);
    else if (!skipped(child)) {
      parts.push(say(child, t));
      key += `⟦${parts.length}⟧`;
    }
  }
  if (!parts.length) return [t(key)];
  // Prefer the whole sentence. If it is not known, each stretch of text is translated by itself.
  const whole = t(key.replace(/⟦(\d+)⟧/g, "{$1}"));
  const text = whole !== key.replace(/⟦(\d+)⟧/g, "{$1}") ? whole.replace(/\{(\d+)\}/g, "⟦$1⟧") : key.split(/(⟦\d+⟧)/).map((p) => (p.startsWith("⟦") ? p : t(p))).join("");
  return text.split(/(⟦\d+⟧)/).filter(Boolean).map((p, i) => {
    const n = /^⟦(\d+)⟧$/.exec(p);
    if (!n) return p;
    const part = parts[Number(n[1]) - 1];
    return isValidElement(part) && part.key === null ? cloneElement(part, { key: `s${i}` }) : Children.toArray(part);
  });
}
