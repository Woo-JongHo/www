/** W-24 원본은 예제 검증에서만 사용한다. */
import type { DashboardWorkDetail, WorkDecision } from "../../src/contracts/model/dashboard";
import { projectWork, type WorkSnapshot } from "../../src/dashboard/renderer/work-model";
import fixture from "./www-work.json";

export function workDetailExample(): DashboardWorkDetail {
  return {
    projectKey: fixture.projectId, workId: fixture.workId, title: fixture.title, owner: "QA", status: "in_progress",
    capturedAt: fixture.events.at(-1)!.at, digest: "snapshot", sourcePath: "work.json", areas: ["ui"],
    currentTaskId: null, plan: [], nextAction: null, blockedReason: null,
    documents: [{ kind: "spec", path: "spec.md", status: "available", message: null, content: `# 작업\n\n## 요청과 목적\n\n${fixture.goal}\n\n## 범위` }],
    decisions: fixture.decisions.map((item): WorkDecision => {
      if (item.status !== "proposed" && item.status !== "adopted") throw Error("예제 결정 상태 오류");
      return {
        ...item, status: item.status, updatedAt: fixture.events.find(event => event.subject === item.id)?.at ?? "",
        proposer: "", statement: item.title, criterionIds: fixture.cases.filter(row => row.decisionId === item.id).map(row => row.id),
      };
    }),
    criteria: fixture.cases.map(item => {
      if (item.result !== "failed" && item.result !== "passed" && item.result !== "not_run") throw Error("예제 결과 오류");
      return {
        id: item.id, description: item.title, required: true, evidenceCount: item.result === "not_run" ? 0 : 1,
        result: item.result === "not_run" ? "unverified" : item.result,
        applicability: { status: item.result === "not_run" ? "missing" : "current", reasons: [] },
      };
    }),
  };
}

// 예제의 실제값, 담당자, 전달은 실제 원장에 없는 정보여서 테스트에서만 결합한다.
export function workExample(): WorkSnapshot {
  const snapshot = projectWork(workDetailExample());
  return {
    ...snapshot, branch: fixture.branch, revision: fixture.revision, environment: fixture.environment,
    cases: snapshot.cases.map(item => {
      const { expected, actual, version } = fixture.cases.find(row => row.id === item.id)!;
      return { ...item, expected, actual, version };
    }),
    agents: fixture.agents.map(agent => ({ ...agent, criterionIds: [] })),
    dependencies: fixture.dependencies.map(([from, to]) => [from, to]),
    events: fixture.events.map(event => ({ ...event, id: `event-${event.seq}` })),
  };
}
