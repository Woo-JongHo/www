/**
 * @architecture arch.development.evidence.verification
 * @implements RESP-DEVELOPMENT-EVIDENCE-VERIFICATION
 */
import childProcess from "node:child_process";

export interface GitHubCompletion {
  repository: string;
  baseBranch: string;
  issues: { number: number; criterionId: string }[];
  requiredPullRequests: number[];
}

const pullFields = "number merged baseRefName repository { nameWithOwner }";
const repositoryName = /^[\w.-]+\/[\w.-]+$/;

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
}

function number(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function parseGitHubCompletion(value: unknown): GitHubCompletion {
  const { repository, baseBranch, issues, requiredPullRequests } = object(value);
  if (typeof repository !== "string" || !repositoryName.test(repository)
    || typeof baseBranch !== "string" || !baseBranch.trim() || baseBranch !== baseBranch.trim()
    || !Array.isArray(issues) || issues.length < 1 || issues.length > 50
    || !Array.isArray(requiredPullRequests) || requiredPullRequests.length > 50
    || !requiredPullRequests.every(number) || new Set(requiredPullRequests).size !== requiredPullRequests.length) {
    throw new Error("GitHub 상위 목표에는 저장소, 대상 브랜치와 고정된 이슈·PR 목록이 필요합니다.");
  }
  const fixed = issues.map((item: unknown) => {
    const { number: id, criterionId } = object(item);
    if (!number(id) || typeof criterionId !== "string" || !criterionId.trim()) {
      throw new Error("GitHub 이슈 번호와 필수 수용 기준 ID를 연결해야 합니다.");
    }
    return { number: id, criterionId };
  });
  if (new Set(fixed.map(item => item.number)).size !== fixed.length
    || new Set(fixed.map(item => item.criterionId)).size !== fixed.length) {
    throw new Error("GitHub 이슈와 필수 수용 기준을 중복 연결할 수 없습니다.");
  }
  return {
    repository, baseBranch, issues: fixed.sort((a, b) => a.number - b.number),
    requiredPullRequests: [...requiredPullRequests].sort((a, b) => a - b),
  };
}

function mergedToBase(value: unknown, scope: GitHubCompletion): boolean {
  const pull = object(value);
  const repository = object(pull.repository).nameWithOwner;
  return number(pull.number) && pull.merged === true && pull.baseRefName === scope.baseBranch
    && typeof repository === "string" && repository.toLowerCase() === scope.repository.toLowerCase();
}

export function assessGitHubResponse(scope: GitHubCompletion, response: unknown): string[] {
  const result = object(response);
  const repository = object(object(result.data).repository);
  if (result.errors !== undefined || typeof repository.nameWithOwner !== "string"
    || repository.nameWithOwner.toLowerCase() !== scope.repository.toLowerCase()) {
    return ["GitHub 조회 실패: 대상 저장소의 이슈·PR 상태를 확인할 수 없습니다."];
  }
  const reasons: string[] = [];
  for (const { number: id } of scope.issues) {
    const issue = object(repository[`issue${id}`]);
    const events = object(issue.timelineItems).nodes;
    if (issue.number !== id || !["OPEN", "CLOSED"].includes(String(issue.state)) || !Array.isArray(events)) {
      reasons.push(`GitHub #${id}: 이슈 상태 조회 실패`);
    } else if (issue.state === "OPEN") {
      reasons.push(`GitHub #${id}: 이슈 열림`);
    } else if (issue.stateReason !== "COMPLETED") {
      reasons.push(`GitHub #${id}: 해결 완료로 종료되지 않음`);
    } else if (events.length !== 1 || !mergedToBase(object(events[0]).closer, scope)) {
      reasons.push(`GitHub #${id}: 종료 근거가 되는 병합 PR 미확인`);
    }
  }
  for (const id of scope.requiredPullRequests) {
    const pull = object(repository[`pull${id}`]);
    if (pull.number !== id || typeof pull.merged !== "boolean") reasons.push(`GitHub PR #${id}: 상태 조회 실패`);
    else if (!mergedToBase(pull, scope)) reasons.push(`GitHub PR #${id}: ${scope.baseBranch} 병합 미확인`);
  }
  return reasons;
}

export async function assessGitHubCompletion(scope: GitHubCompletion): Promise<string[]> {
  const [owner, name] = scope.repository.split("/");
  const fields = [
    ...scope.issues.map(({ number: id }) => `issue${id}: issue(number:${id}) {
      number state stateReason
      timelineItems(last:1, itemTypes:[CLOSED_EVENT]) {
        nodes { ... on ClosedEvent { closer { ... on PullRequest { ${pullFields} } } } }
      }
    }`),
    ...scope.requiredPullRequests.map(id => `pull${id}: pullRequest(number:${id}) { ${pullFields} }`),
  ];
  const query = `query($owner:String!, $name:String!) {
    repository(owner:$owner, name:$name) { nameWithOwner ${fields.join("\n")} }
  }`;
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      childProcess.execFile("gh", ["api", "--hostname", "github.com", "graphql",
        "-f", `owner=${owner}`, "-f", `name=${name}`, "-f", `query=${query}`], {
        timeout: 15_000, maxBuffer: 512_000,
      }, (error, output) => {
        if (error) reject(error);
        else resolve(output);
      });
    });
    const response: unknown = JSON.parse(stdout);
    return assessGitHubResponse(scope, response);
  } catch {
    return ["GitHub 조회 실패: 현재 상태를 확인할 수 없습니다."];
  }
}
