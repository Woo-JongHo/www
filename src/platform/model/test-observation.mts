/**
 * @moduleApi
 * @architecture arch.verification.observation
 * @implements RESP-VERIFICATION-OBSERVATION
 */
export type TestCaseStatus = "passed" | "failed" | "skipped" | "todo";

export interface TestCaseObservation {
  name: string;
  status: TestCaseStatus;
  file?: string;
  suite?: string;
}

export interface TestObservation {
  recognized: boolean;
  cases: TestCaseObservation[];
  omitted: number;
  summary?: TestSummary;
  partial?: boolean;
}

export interface TestSummary {
  passed: number;
  failed: number;
  skipped: number;
  todo: number;
  total: number;
}

export function isTestSummary(value: unknown): value is TestSummary {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { passed, failed, skipped, todo, total } = value as TestSummary;
  return Object.keys(value).length === 5 && [passed, failed, skipped, todo, total].every(n => Number.isSafeInteger(n) && n >= 0)
    && passed + failed + skipped + todo === total;
}

const BUN_STATUS: Readonly<Record<string, TestCaseStatus | undefined>> = { pass: "passed", fail: "failed", skip: "skipped", todo: "todo" };
const MAX_LINE_UNITS = 32_768;
const MAX_CASE_UNITS = 262_144;
const TEST_FILE = /^(?:[^:\r\n]*[/\\]|[A-Za-z]:[/\\][^:\r\n]*[/\\]?)?[^:/\\\r\n]+\.(?:[cm]?[jt]s|[jt]sx)$/;

const verificationTargets = new Map([
  ["test/test-observation.test.ts", "테스트 출력 해석"],
  ["test/workflow-windows-command.test.ts", "Windows 실행 파일 선택"],
]);

function groupIdentity({ file, suite }: TestCaseObservation) {
  if (file) {
    const path = file.replace(/\\/g, "/").replace(/^\.\//, "");
    return { key: `file:${path}`, name: verificationTargets.get(path) ?? file };
  }
  if (suite) return { key: `suite:${suite}`, name: suite };
  return { key: "unknown", name: "분류 미확인" };
}

export function groupTestCases(cases: readonly TestCaseObservation[]) {
  const groups = new Map<string, {
    key: string;
    name: string;
    cases: TestCaseObservation[];
    counts: Record<TestCaseStatus, number>;
  }>();
  for (const result of cases) {
    const identity = groupIdentity(result);
    let group = groups.get(identity.key);
    if (!group) {
      group = { ...identity, cases: [], counts: { passed: 0, failed: 0, skipped: 0, todo: 0 } };
      groups.set(group.key, group);
    }
    group.cases.push(result);
    group.counts[result.status] += 1;
  }
  return [...groups.values()].sort((a, b) => Number(b.counts.failed > 0) - Number(a.counts.failed > 0));
}

function caseUnits({ name, file, suite }: TestCaseObservation) {
  return name.length + (file?.length ?? 0) + (suite?.length ?? 0) + 16;
}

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
  const separator = name.indexOf(" > ");
  return separator > 0 ? { name, status, suite: name.slice(0, separator) } : { name, status };
}

export function createTestOutputReader() {
  const observation: TestObservation = { recognized: false, cases: [], omitted: 0 };
  let reporter: "tap" | "bun" | null = null;
  let tapResultsSeen = false;
  const tapScopes: { indent: number; name: string; hasChildren: boolean }[] = [];
  let pendingTapCase: { result: TestCaseObservation; oversized: boolean } | null = null;
  let yamlIndent: number | null = null;
  let bunFailureSeen = false;
  let bunFile: string | undefined;
  let retainedUnits = 0;
  let failureUnits = 0;
  const otherCaseIndexes: number[] = [];
  let partial = "";
  let oversizedLine = false;
  let bunSummary: Partial<Record<TestCaseStatus, number>> | null = null;
  let bunHeaders = 0;
  let bunSummaries = 0;
  let tapReporterSeen = false;

  const resetBunSummary = () => { bunSummary = null; };

  const acceptBunSummaryLine = (line: string) => {
    const count = /^\s*(\d+)\s+(pass|fail|skip|todo)(?:ed|ped)?\s*$/.exec(line);
    if (count) {
      bunSummary ??= {};
      const status = BUN_STATUS[count[2]];
      if (status) bunSummary[status] = Number(count[1]);
      return true;
    }
    if (bunSummary && /^\s*\d+\s+expect\(\) calls\s*$/.test(line)) return true;
    const ran = /^Ran (\d+) tests? across\b/.exec(line);
    if (bunSummary && ran) {
      const summary = {
        passed  : bunSummary.passed  ?? 0,
        failed  : bunSummary.failed  ?? 0,
        skipped : bunSummary.skipped ?? 0,
        todo    : bunSummary.todo    ?? 0,
        total   : Number(ran[1]),
      };
      if (!tapReporterSeen && bunHeaders <= 1 && bunSummaries === 0 && isTestSummary(summary)) {
        observation.recognized = true;
        observation.summary = summary;
      }
      if (bunSummaries > 0) delete observation.summary;
      bunSummaries += 1;
      resetBunSummary();
      return true;
    }
    if (line.trim()) resetBunSummary();
    return false;
  };

  const recordCase = (result: TestCaseObservation | null, oversized: boolean) => {
    if (!result) return;
    if (oversized) {
      observation.omitted += 1;
      return;
    }
    const units = caseUnits(result);
    if (result.status === "failed" && failureUnits + units <= MAX_CASE_UNITS) {
      while (retainedUnits + units > MAX_CASE_UNITS) {
        const index = otherCaseIndexes.pop();
        if (index === undefined) break;
        retainedUnits -= caseUnits(observation.cases[index]);
        observation.cases.splice(index, 1);
        observation.omitted += 1;
      }
    }
    if (retainedUnits + units > MAX_CASE_UNITS) {
      observation.omitted += 1;
      return;
    }
    retainedUnits += units;
    if (result.status === "failed") failureUnits += units;
    else otherCaseIndexes.push(observation.cases.length);
    observation.cases.push(result);
  };

  const finishTapCase = () => {
    if (pendingTapCase) recordCase(pendingTapCase.result, pendingTapCase.oversized);
    pendingTapCase = null;
  };

  function acceptTapLine(line: string, label: string, indent: number, oversized: boolean) {
    if (/^Bail out!/.test(label) || (tapResultsSeen && /^1\.\.\d+(?:\s|$)/.test(line))) {
      reporter = null;
      return;
    }
    const subtest = /^# Subtest:\s+(.+)$/.exec(label);
    const result = tapCase(line);
    tapResultsSeen ||= result !== null || /^(?:not ok|ok)(?:\s|$)/.test(label);
    if (!subtest && !result) return;

    const scope = tapScopes.at(-1);
    const closingScope = scope?.indent === indent ? scope : undefined;
    while ((tapScopes.at(-1)?.indent ?? -1) >= indent) tapScopes.pop();
    const parent = tapScopes.at(-1);
    if (parent) parent.hasChildren = true;
    if (subtest) {
      tapScopes.push({ indent, name: subtest[1], hasChildren: false });
    } else if (result) {
      if (closingScope?.hasChildren) return;
      const outer = tapScopes[0]?.name ?? (closingScope?.name === result.name ? closingScope.name : undefined);
      if (outer && TEST_FILE.test(outer)) result.file = outer;
      const suite = tapScopes[result.file ? 1 : 0]?.name;
      if (suite) result.suite = suite;
      if (!oversized && tapScopes.length) result.name = [...tapScopes.map(scope => scope.name), result.name].join(" > ");
      if (closingScope) pendingTapCase = { result, oversized };
      else recordCase(result, oversized);
    }
  }

  const acceptLine = (raw: string, oversized: boolean) => {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, "").trimEnd();
    acceptBunSummaryLine(line);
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
      delete observation.summary;
      tapReporterSeen = true;
      tapResultsSeen = false;
      tapScopes.length = 0;
      observation.recognized = true;
      return;
    }
    if (/^bun test v\d+\.\d+\.\d+(?:[-+]\S+)?(?: \([^)]*\))?$/.test(line)) {
      reporter = "bun";
      delete observation.summary;
      bunHeaders += 1;
      bunFailureSeen = false;
      bunFile = undefined;
      observation.recognized = true;
      return;
    }

    if (reporter === "tap") {
      acceptTapLine(line, label, indent, oversized);
    } else if (reporter === "bun") {
      if (/^Ran \d+ tests? across\b/.test(line) || (bunFailureSeen && /^\d+ tests? failed:$/.test(line))) {
        reporter = null;
        return;
      }
      if (line.endsWith(":") && TEST_FILE.test(line.slice(0, -1))) {
        bunFile = line.slice(0, -1);
        return;
      }
      if (/^\d+ tests? failed:$/.test(line)) bunFile = undefined;
      const result = bunCase(line);
      if (result && bunFile) result.file = bunFile;
      if (result?.status === "failed") bunFailureSeen = true;
      recordCase(result, oversized);
    }
  };

  // Keep the reporter prefix so oversized case lines still count as omissions.
  const appendLine = (output: string, from: number, end: number) => {
    const remaining = MAX_LINE_UNITS - partial.length;
    partial += output.slice(from, Math.min(end, from + remaining));
    oversizedLine ||= end - from > remaining;
  };

  const push = (output: string) => {
    let from = 0;
    let end: number;
    while ((end = output.indexOf("\n", from)) !== -1) {
      appendLine(output, from, end);
      acceptLine(partial, oversizedLine);
      partial = "";
      oversizedLine = false;
      from = end + 1;
    }
    appendLine(output, from, output.length);
  };

  const finish = () => {
    if (partial) acceptLine(partial, oversizedLine);
    finishTapCase();
    partial = "";
    oversizedLine = false;
    return observation;
  };

  return { observation, push, finish };
}

export function mergeTestObservations(first: TestObservation | undefined, second: TestObservation | undefined): TestObservation | undefined {
  if (!first) return second;
  if (!second) return first;
  // 같은 명령의 두 출력에서 겹친 사례만 상쇄한다. 한 출력 안의 반복 실행은 남긴다.
  const key = (item: TestCaseObservation) => JSON.stringify([groupIdentity(item).key, item.name, item.status]);
  const counts = new Map<string, number>();
  for (const item of first.cases) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  const extra = second.cases.filter(item => {
    const id = key(item);
    const left = counts.get(id) ?? 0;
    if (!left) return true;
    counts.set(id, left - 1);
    return false;
  });
  const unmatched = extra.length > 0 && [...counts.values()].some(count => count > 0);
  const combined = unmatched ? [...first.cases, ...extra] : extra.length ? second.cases : first.cases;
  const observed = { passed: 0, failed: 0, skipped: 0, todo: 0 };
  for (const item of combined) observed[item.status]++;
  const summary = second.summary ?? first.summary;
  const testStatuses: TestCaseStatus[] = ["passed", "failed", "skipped", "todo"];
  const inconsistent = summary && (testStatuses.some(status => observed[status] > summary[status])
    || first.summary && second.summary && testStatuses.some(status => first.summary![status] !== second.summary![status]));
  const partial = first.partial || second.partial || unmatched || inconsistent;
  let remaining = MAX_CASE_UNITS;
  const prioritized = unmatched ? [...combined.filter(item => item.status === "failed"), ...combined.filter(item => item.status !== "failed")] : combined;
  const retained = new Set<TestCaseObservation>();
  for (const item of prioritized) {
    const size = caseUnits(item);
    if (size > remaining) continue;
    retained.add(item);
    remaining -= size;
  }
  const cases = combined.filter(item => retained.has(item));
  const knownTotal = Math.max(first.cases.length + first.omitted, second.cases.length + second.omitted, combined.length);
  return {
    recognized : first.recognized || second.recognized,
    cases,
    omitted: knownTotal - cases.length,
    ...(summary && !inconsistent ? { summary } : {}),
    ...(partial ? { partial: true } : {}),
  };
}

export function unobservedTestCount({ cases, omitted, summary }: TestObservation): number {
  return summary ? Math.max(0, summary.total - cases.length - omitted) : 0;
}

export function readTestOutput(output: string): TestObservation {
  const reader = createTestOutputReader();
  reader.push(output);
  return reader.finish();
}
