import { feature, type evaluate } from "./architecture-health.ts";

interface Run {
  id: string;
  at: number;
  failed: boolean;
  path: string;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// 원장 자체의 판정은 소스 변경 등으로도 실패한다. 테스트 프로세스의 종료 결과만 센다.
export function testRuns(path: string, text: string): Run[] {
  const record: unknown = JSON.parse(text);
  if (!object(record) || !object(record.workflow) || !Array.isArray(record.workflow.verifications)) return [];
  const runs: Run[] = [];
  for (const row of record.workflow.verifications) {
    if (!object(row) || row.executor !== "process" || typeof row.id !== "string" || !row.id
      || !Array.isArray(row.args) || typeof row.completedAt !== "string" || row.signal || row.error
      || typeof row.exitCode !== "number" || !Number.isInteger(row.exitCode) || row.exitCode < 0) continue;
    const program = row.requestedCommand ?? row.command;
    if (typeof program !== "string") continue;
    const runner = program.split(/[\\/]/).pop()?.replace(/\.(exe|cmd)$/i, "");
    const [first, second] = row.args;
    const test = (runner === "bun" && first === "test") || (runner === "node" && first === "--test")
      || (runner === "npm" && (first === "test" || (first === "run" && second === "test")));
    const at = Date.parse(row.completedAt);
    if (test && Number.isFinite(at)) runs.push({ id: row.id, at, failed: row.exitCode !== 0, path });
  }
  return runs;
}

type Change = { id: string; files: string[]; moves?: number };

function changeSummary(changes: Change[]) {
  if (!changes.length) return "변경 기록 없음 · 잠정";
  const total = changes.reduce((sum, change) => sum + change.files.length, 0);
  const moves = changes.reduce((sum, change) => sum + (change.moves ?? 0), 0);
  const ordinary = changes.filter(change => !change.moves);
  const average = ordinary.length
    ? round(ordinary.reduce((sum, change) => sum + change.files.length, 0) / ordinary.length) + "파일"
    : "표본 없음";
  return `제품 변경 ${changes.length}건 · 평균 ${round(total / changes.length)}경로 · 이동 ${moves}쌍을 합치면 평균 ${round((total - moves) / changes.length)}파일 · 이동 없는 ${ordinary.length}건 평균 ${average}`;
}
const round = (n: number) => Math.round(n * 100) / 100;

export function scoreHealth(snapshot: ReturnType<typeof evaluate>, changes: Change[], runs: Run[]) {
  const { metrics, cost, productFiles, directlyTested } = snapshot;
  const [cohesion, coupling, callers, complexity, duplication, boundary, state, , isolation, exports] = metrics;
  const ratio = (m: typeof cohesion) => m.score / m.max;
  const recent = changes.slice(-30);
  const counts = new Map<string, number>();
  let spread = 0;
  for (const change of recent) {
    const areas = new Set(change.files.map(feature)).size;
    spread += 1 / (1 + (change.files.length - 1) / 10 + (areas - 1) / 5);
    for (const file of change.files) counts.set(file, (counts.get(file) ?? 0) + 1);
  }
  const hot = [...counts].sort(([a,x],[b,y]) => y - x || a.localeCompare(b, "en"));
  const peak = hot[0]?.[1] ?? 0;
  const concentration = recent.length > 1 ? (peak - 1) / (recent.length - 1) : 0;
  const attempts = [...new Map(runs.map(run => [run.id, run])).values()]
    .sort((a,b) => b.at - a.at || a.id.localeCompare(b.id, "en")).slice(0,200);
  const failures = attempts.filter(run => run.failed);
  const n = attempts.length;
  const evidence = n ? n + "회 중 실패 " + failures.length + "회" : "테스트 기록 없음 · 잠정";
  const window = n ? new Date(attempts[n-1].at).toISOString().slice(0,10) + " ~ " + new Date(attempts[0].at).toISOString().slice(0,10) : "기록 없음";
  const result: typeof metrics = [];
  function add(name: string, max: number, value: number, measure: string, detail: string, files: string[]) {
    result.push({ name, max, score: round(value), measure, detail, files: [...new Set(files)].slice(0,6) });
  }
  function explain(...items: typeof metrics) {
    return items.map(m => m.name + " " + m.score + "/" + m.max + " · " + m.measure + " · " + m.detail).join(" ");
  }
  add("변경 비용", 25, 15 * (recent.length ? spread / recent.length : 0.5) + 10 * ratio(callers),
    changeSummary(recent),
    "첫 부모 기준 최근 제품 변경 30건까지. 최초 커밋과 미커밋 변경 제외. Git 유사도 50% 이상 경로 이동은 삭제와 추가를 한 쌍으로 표시한다. 점수는 기존 경로 수 기준이다. 15점 × 평균 1/(1 + (파일 수−1)/10 + (기능 수−1)/5). 기록 없으면 7.5점. 나머지 10점은 " + explain(callers),
    recent.slice().reverse().map(c => c.id.slice(0,8) + " · " + c.files.length + "경로 · 이동 " + (c.moves ?? 0) + "쌍 · " + new Set(c.files.map(feature)).size + "기능"));
  add("의존성 건강도", 20, 8 * ratio(coupling) + 6 * ratio(cohesion) + 6 * ratio(boundary),
    "기능 간 " + cost.cross + " / 전체 " + cost.edges, "결합 8점 · 응집 6점 · 공개 경계 6점. " + explain(coupling, cohesion, boundary),
    [...boundary.files, ...coupling.files, ...cohesion.files]);
  add("코드 복잡도", 15, 10 * ratio(complexity) + 5 * ratio(state), complexity.measure,
    "함수 분기 10점 · 상태 집중 5점. " + explain(complexity, state), [...complexity.files, ...state.files]);
  add("안정성", 15, 12 * (n - failures.length + 1) / (n + 2) + 3 * ratio(isolation), evidence,
    window + " UTC. 원장에 남은 최근 테스트 명령 최대 200회. 재시도 포함, 실행 ID 중복 제거. 12 × (정상 종료+1)/(실행+2). 기록 없으면 6점. 순환 격리 3점. " + explain(isolation),
    [...failures.map(run => run.path + " · " + run.id.slice(0,16)), ...isolation.files]);
  add("테스트 신뢰성", 15, 10 * directlyTested / productFiles + 5 * Math.min(n / 30, 1),
    "직접 참조 " + directlyTested + "/" + productFiles + "파일", "직접 참조한 제품 파일 비율 10점 + 원장 테스트 표본 30회까지 비례 5점. 실제 실행 줄 커버리지는 측정하지 않는다.", metrics[7].files);
  add("유지보수성", 10, 4 * ratio(duplication) + 3 * ratio(exports) + 3 * (recent.length > 1 ? 1 - concentration : 0.5),
    "최다 변경 " + peak + "/" + recent.length + "건", "변경 분산 3 × (변경 건수−최다 변경 횟수)/(변경 건수−1). 2건 미만이면 1.5점. 중복 4점 · 내보내기 3점. " + explain(duplication, exports),
    hot.map(([file,count]) => file + " · " + count + "회"));
  return { cost, metrics: result, total: round(result.reduce((sum,m) => sum + m.score, 0)) };
}
