/**
 * @architecture arch.chat.messages.projection
 * @implements RESP-CHAT-MESSAGES-PROJECTION
 */
export type TestCaseStatus = "passed" | "failed" | "skipped" | "todo";

export interface TestCaseObservation {
  name: string;
  status: TestCaseStatus;
}

export interface TestObservation {
  recognized: boolean;
  cases: TestCaseObservation[];
  omitted: number;
}

const BUN_STATUS: Readonly<Record<string, TestCaseStatus | undefined>> = { pass: "passed", fail: "failed", skip: "skipped", todo: "todo" };
const MAX_LINE_UNITS = 32_768;
const MAX_CASE_UNITS = 262_144;

function tapCase(line: string): TestCaseObservation | null {
  const point = /^(not ok|ok)(?=\s|$)\s*(.*)$/.exec(line.trimStart());
  if (!point) return null;
  const description = point[2].replace(/^\d+(?:\s+|$)/, "").replace(/^-\s+/, "");
  const directive = /(?:^|\s+)#\s*(SKIP|TODO)(?=\s|$)/i.exec(description);
  const name = (directive ? description.slice(0, directive.index) : description).trim();
  if (!name) return null;
  const status = directive ? (directive[1].toLowerCase() === "skip" ? "skipped" : "todo")
    : point[1] === "ok" ? "passed" : "failed";
  return { name, status };
}

function bunCase(line: string): TestCaseObservation | null {
  const match = /^\((pass|fail|skip|todo)\)\s+(.+?)\s*$/.exec(line);
  if (!match) return null;
  const name = match[2].replace(/\s+\[\d+(?:\.\d+)?(?:ms|s)\]$/, "").trim();
  const status = BUN_STATUS[match[1]];
  if (!name || !status) return null;
  return { name, status };
}

export function createTestOutputReader() {
  const observation: TestObservation = { recognized: false, cases: [], omitted: 0 };
  let reporter: "tap" | "bun" | null = null;
  let tapResultsSeen = false;
  const tapScopes: { indent: number; name: string }[] = [];
  let pendingTapCase: TestCaseObservation | null = null;
  let yamlIndent: number | null = null;
  let bunFailureSeen = false;
  let retainedUnits = 0;
  let partial = "";
  let skippingLine = false;

  const recordCase = (result: TestCaseObservation | null) => {
    if (!result) return;
    retainedUnits += result.name.length + 16;
    if (retainedUnits <= MAX_CASE_UNITS) observation.cases.push(result);
    else observation.omitted += 1;
  };

  const finishTapCase = () => {
    recordCase(pendingTapCase);
    pendingTapCase = null;
  };

  const acceptLine = (raw: string) => {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, "").trimEnd();
    const label = line.trimStart();
    const indent = line.length - label.length;
    if (yamlIndent !== null) {
      if (indent !== yamlIndent) return;
      if (/^type:\s*(?:'suite'|"suite"|suite)$/.test(label)) pendingTapCase = null;
      if (label === "...") {
        yamlIndent = null;
        finishTapCase();
      }
      return;
    }
    if (reporter === "tap" && label === "---" && indent > 0) { yamlIndent = indent; return; }
    finishTapCase();
    if (/^TAP version (?:13|14)$/.test(line)) {
      reporter = "tap";
      tapResultsSeen = false;
      tapScopes.length = 0;
      observation.recognized = true;
      return;
    }
    if (/^bun test v\d+\.\d+\.\d+(?:[-+]\S+)?(?: \([^)]*\))?$/.test(line)) {
      reporter = "bun";
      bunFailureSeen = false;
      observation.recognized = true;
      return;
    }

    if (reporter === "tap") {
      if (/^Bail out!/.test(label) || (tapResultsSeen && /^1\.\.\d+(?:\s|$)/.test(line))) {
        reporter = null;
        return;
      }
      const subtest = /^# Subtest:\s+(.+)$/.exec(label);
      const result = tapCase(line);
      tapResultsSeen ||= result !== null || /^(?:not ok|ok)(?:\s|$)/.test(label);
      if (!subtest && !result) return;

      const hasSubtestHeader = tapScopes.at(-1)?.indent === indent;
      while ((tapScopes.at(-1)?.indent ?? -1) >= indent) tapScopes.pop();
      if (subtest) {
        tapScopes.push({ indent, name: subtest[1] });
      } else if (result) {
        if (tapScopes.length) result.name = [...tapScopes.map(scope => scope.name), result.name].join(" > ");
        if (hasSubtestHeader) pendingTapCase = result;
        else recordCase(result);
      }
    } else if (reporter === "bun") {
      if (/^Ran \d+ tests? across\b/.test(line) || (bunFailureSeen && /^\d+ tests? failed:$/.test(line))) {
        reporter = null;
        return;
      }
      const result = bunCase(line);
      if (result?.status === "failed") bunFailureSeen = true;
      recordCase(result);
    }
  };

  const push = (output: string) => {
    let from = 0;
    let end: number;
    while ((end = output.indexOf("\n", from)) !== -1) {
      if (!skippingLine && partial.length + end - from <= MAX_LINE_UNITS) {
        acceptLine(partial + output.slice(from, end));
      }
      partial = "";
      skippingLine = false;
      from = end + 1;
    }
    if (!skippingLine && partial.length + output.length - from <= MAX_LINE_UNITS) partial += output.slice(from);
    else {
      partial = "";
      skippingLine = true;
    }
  };

  const finish = () => {
    if (partial) acceptLine(partial);
    finishTapCase();
    partial = "";
    return observation;
  };

  return { observation, push, finish };
}

export function readTestOutput(output: string): TestObservation {
  const reader = createTestOutputReader();
  reader.push(output);
  return reader.finish();
}
