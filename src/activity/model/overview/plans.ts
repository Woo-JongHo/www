/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import { toString as markdownText } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { PlanStep } from "../native-activity";
import type { WwwPlanSnapshot } from "../www-activity";
import { record, text } from "./event";

export type AgentPlanStep = PlanStep & { description?: string; children?: PlanStep[] };

function isStatus(value: unknown): value is PlanStep["status"] {
  return value === "pending" || value === "inProgress" || value === "completed";
}

export function planRows(items: unknown[]): PlanStep[] {
  return items.flatMap(value => {
    const row = record(value);
    return text(row.step) && isStatus(row.status)
      ? [{ step: text(row.step), status: row.status }] : [];
  });
}

export function publishedTodoRows(items: unknown[]): AgentPlanStep[] {
  if (items.length < 1 || items.length > 24) return [];
  const rows: AgentPlanStep[] = [];
  let rowCount = 0;
  let active = 0;
  for (const value of items) {
    const row = record(value);
    const keys = Object.keys(row);
    if (keys.length < 2 || keys.length > 4 || !keys.every(key => key === "step" || key === "status" || key === "description" || key === "children")
      || !text(row.step) || !isStatus(row.status)) return [];
    if (row.description !== undefined && !text(row.description)) return [];
    if (row.status === "inProgress" && ++active > 1) return [];
    if (++rowCount > 24) return [];
    const children = row.children;
    if (children !== undefined && (!Array.isArray(children) || children.length < 1)) return [];
    let childActive = 0;
    const parsedChildren: PlanStep[] = [];
    for (const child of children ?? []) {
      const nested = record(child);
      if (Object.keys(nested).length !== 2 || !text(nested.step) || !isStatus(nested.status)) return [];
      if (nested.status === "inProgress" && ++childActive > 1) return [];
      if (++rowCount > 24) return [];
      parsedChildren.push({ step: text(nested.step), status: nested.status });
    }
    const parsed = { step: text(row.step), status: row.status,
      ...(row.description === undefined ? {} : { description: text(row.description) }) };
    rows.push(parsedChildren.length > 0 ? { ...parsed, children: parsedChildren } : parsed);
  }
  return rows;
}

export function activeIndex(plan: PlanStep[]): number | null {
  const indexes = plan.flatMap((step, index) => step.status === "inProgress" ? [index] : []);
  return indexes.length === 1 ? indexes[0] ?? null : null;
}

const checklistParser = unified().use(remarkParse).use(remarkGfm);
type MarkdownList = Extract<ReturnType<typeof checklistParser.parse>["children"][number], { type: "list" }>;

export function documentChecklist(document: WwwPlanSnapshot | null): PlanStep[] {
  if (document?.status !== "available" || !document.content) return [];
  const plan: PlanStep[] = [];
  function readList(list: MarkdownList): void {
    for (const item of list.children) {
      if (typeof item.checked === "boolean") {
        const label = item.children.find(child => child.type === "paragraph");
        const step = markdownText(label, { includeHtml: false }).trim();
        if (step) plan.push({ step, status: item.checked ? "completed" : "pending" });
      }
      for (const child of item.children) if (child.type === "list") readList(child);
    }
  }
  for (const child of checklistParser.parse(document.content).children) {
    if (child.type === "list") readList(child);
  }
  return plan;
}
