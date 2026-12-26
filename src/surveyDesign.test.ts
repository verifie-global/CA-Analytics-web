import { describe, expect, it } from "vitest";
import {
  duplicateQuestion, issues, newQuestion, nextIndex, normalizeQuestions, questionTypes, scale, templates,
  type BranchRule, type Question, type QuestionType,
} from "./surveyDesign";

function question(type: QuestionType): Question {
  const q = newQuestion(type);
  q.prompt = "Service";
  q.options.forEach((option, i) => { option.label = "Option " + i; });
  return q;
}

const rule = (op: BranchRule["op"], value: string, target = "end"): BranchRule => ({ op, value, target });

describe("survey design validation", () => {
  it("accepts empty drafts, enforces size limits and detects duplicate or invalid IDs", () => {
    expect(issues([])).toEqual([]);
    const list = Array.from({ length: 60 }, () => question("text"));
    expect(issues(list)).toEqual([]);
    expect(issues([...list, question("csat")])).toEqual([{ index: 60, code: "limit" }]);
    expect(issues([list[0], list[0]])).toContainEqual({ index: 0, code: "question" });
    for (const id of ["not-an-id", "00000000-0000-0000-0000-000000000000", "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA"])
      expect(issues([{ ...list[0], id }])).toContainEqual({ index: 0, code: "question" });
  });

  it("trims prompts and choice labels without mutating drafts or silently repairing invalid choices", () => {
    const q = question("multiple");
    q.prompt = "  " + "x".repeat(500) + " ";
    q.options[0].label = "  Yes  ";
    q.options[1].label = "yes";
    expect(issues([q])).toEqual([{ index: 0, code: "labels" }]);
    q.options[1].label = "n".repeat(160);
    expect(issues([q])).toEqual([]);
    const [clean] = normalizeQuestions([q]);
    expect(clean.prompt).toHaveLength(500);
    expect(clean.options[0].label).toBe("Yes");
    expect(q.options[0].label).toBe("  Yes  ");
    q.options[1].label += "n";
    expect(issues([q])).toContainEqual({ index: 0, code: "labels" });
    q.options[1].id = q.options[0].id;
    expect(issues([q])).toContainEqual({ index: 0, code: "options" });
    for (const prompt of ["   ", "x".repeat(501), "bad\0text"])
      expect(issues([{ ...q, prompt }])).toContainEqual({ index: 0, code: "prompt" });
  });

  it("requires 2–20 options for choice questions and none for other types", () => {
    const q = question("single");
    const options = Array.from({ length: 21 }, (_, i) => ({ id: crypto.randomUUID(), label: String(i) }));
    for (const count of [0, 1, 21])
      expect(issues([{ ...q, options: options.slice(0, count) }])).toContainEqual({ index: 0, code: "options" });
    expect(issues([{ ...q, options: options.slice(0, 20) }])).toEqual([]);
    expect(issues([{ ...q, type: "text" }])).toContainEqual({ index: 0, code: "options" });
  });

  it("rejects incompatible, repeated or excessive conditions", () => {
    const invalid = (type: QuestionType, ...rules: BranchRule[]) =>
      expect(issues([{ ...question(type), rules }])).toContainEqual({ index: 0, code: "rules" });
    for (const value of ["", "-1", "11", "01", "1.0", "1e0", " 5"]) invalid("nps", rule("eq", value));
    invalid("csat", rule("gte", "0"));
    invalid("ces", rule("lte", "8"));
    invalid("friendliness", rule("contains", "3"));
    invalid("yesNo", rule("eq", "true"));
    invalid("text", rule("eq", "hello"));
    invalid("single", rule("eq", crypto.randomUUID()));
    invalid("multiple", rule("contains", crypto.randomUUID()));
    invalid("nps", rule("eq", "0"), rule("eq", "0", "next"));
    const many = scale("nps").flatMap(n => [rule("gte", String(n)), rule("lte", String(n))]);
    expect(issues([{ ...question("nps"), rules: many.slice(0, 20) }])).toEqual([]);
    invalid("nps", ...many.slice(0, 21));
  });

  it("detects broken destinations after reordering or removing a target", () => {
    const a = question("yesNo"), b = question("text");
    a.rules = [rule("eq", "no", b.id)];
    expect(issues([a, b])).toEqual([]);
    expect(issues([b, a])).toEqual([{ index: 1, code: "target" }]);
    expect(issues([a])).toEqual([{ index: 0, code: "target" }]);
    b.next = b.id;
    expect(issues([a, b])).toEqual([{ index: 1, code: "target" }]);
  });
});

describe("survey paths", () => {
  it("matches scores in rule order and distinguishes a skipped rating from a real zero", () => {
    const q = question("nps"), followUp = question("text"), last = question("text");
    q.required = false;
    q.rules = [rule("eq", "0", "end"), rule("lte", "6", "next"), rule("gte", "9", "end")];
    q.next = last.id;
    const list = [q, followUp, last];
    expect(["", "0", "6", "7", "9"].map(value => nextIndex(list, 0, value))).toEqual([2, 3, 1, 2, 3]);
    expect(nextIndex(list, 2, "Thanks")).toBe(3);
  });

  it("remaps choice IDs on duplication and evaluates multiple selections by rule priority", () => {
    const q = question("multiple"), last = question("text");
    q.rules = [rule("contains", q.options[1].id, last.id), rule("contains", q.options[0].id)];
    const copy = duplicateQuestion(q);
    expect(copy.id).not.toBe(q.id);
    expect(copy.options[1].id).not.toBe(q.options[1].id);
    expect(copy.rules[0]).toEqual(rule("contains", copy.options[1].id, last.id));
    const list = [q, copy, question("csat"), last];
    expect(issues(list)).toEqual([]);
    expect(nextIndex(list, 1, copy.options.map(o => o.id))).toBe(3);
    expect(nextIndex(list, 1, [copy.options[0].id])).toBe(4);
    expect(nextIndex(list, 1, [])).toBe(2);
  });

  it("offers localized templates with fresh IDs, valid branches and all supported types", () => {
    for (const locale of ["en", "hy", "ru"] as const) {
      const items = templates(locale);
      expect(items).toHaveLength(3);
      expect(new Set(items.flatMap(t => t.questions.map(q => q.type)))).toEqual(new Set(questionTypes));
      const again = templates(locale);
      items.forEach((t, index) => {
        expect(issues(t.questions)).toEqual([]);
        expect(t.questions.some(q => q.rules.length > 0)).toBe(true);
        expect(again[index].questions[0].id).not.toBe(t.questions[0].id);
        if (locale !== "en") expect(t.name).not.toBe(templates("en")[index].name);
      });
      const [visit, transfer, call] = items.map(t => t.questions);
      expect(nextIndex(visit, 0, "8")).toBe(2);
      expect(nextIndex(transfer, 0, "no")).toBe(2);
      expect(nextIndex(transfer, 1, "7")).toBe(4);
      expect(nextIndex(call, 2, call[2].options[3].id)).toBe(3);
      expect(nextIndex(call, 2, call[2].options[0].id)).toBe(4);
    }
  });
});
