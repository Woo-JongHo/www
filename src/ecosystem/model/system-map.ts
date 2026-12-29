/**
 * WWW의 실행 경계와 핵심 질문을 구조 스냅샷의 책임 및 대표 파일에 연결한다.
 * @architecture arch.blueprint.ecosystem
 * @implements RESP-BLUEPRINT-ECOSYSTEM
 */
interface SourceIndex {
  nodes: readonly { id: string; title: string }[];
  declarations: readonly { nodeId: string; file: string }[];
}

interface Target {
  id: string;
  file: string;
}

export const systemNodes = {
  renderer: {
    title: "사용자 화면", label: "Renderer",
    description: "대화 입력을 전달하고 돌아온 사건을 메시지와 실행 활동으로 표시합니다.",
    id: "arch.chat.workspace", file: "src/workspace/layout/workspace-app.tsx",
  },
  bridge: {
    title: "Preload", label: "IPC",
    description: "격리된 화면에 window.www를 노출해 허용된 IPC 요청과 사건 구독만 연결합니다.",
    id: "arch.native.bridge", file: "src/app/preload.ts",
  },
  main: {
    title: "메인 프로세스", label: "Electron Main",
    description: "세션 ID로 요청을 분배하고, 탭마다 대화 복원과 턴 실행, 승인 및 연결 수명을 관리합니다.",
    id: "arch.native.lifecycle", file: "src/session/main/native-session.ts",
  },
  rpc: {
    title: "JSON-RPC", label: "stdio · JSONL",
    description: "표준 입출력에서 줄 단위로 메시지를 읽고 요청 ID를 기준으로 응답과 알림, 승인 요청을 구분합니다.",
    id: "arch.native.transport", file: "src/codex/main/rpc.ts",
  },
  engine: {
    title: "Codex 실행 엔진", label: "app-server",
    description: "탭별 로컬 자식 프로세스로 대화와 도구 실행을 처리합니다. WWW에서는 실행할 Codex 경로를 선택합니다.",
    id: "arch.native.launch", file: "src/codex/main/native-command.ts",
  },
  storage: {
    title: "앱 로컬 저장소", label: "SQLite · JSON",
    description: "등록한 프로젝트와 앱 설정을 기기별로 관리합니다. 대화 본문은 Codex 이력에서 조회합니다.",
    id: "arch.native.projects", file: "src/projects/main/project-catalog.ts",
  },
  records: {
    title: "프로젝트 작업 기록", label: "docs/work · .www",
    description: "작업 UUID로 원장과 실행 사건, 검증 원문을 연결합니다. 작업판은 연결된 작업의 현재 상태를 읽습니다.",
    id: "arch.development.records.events", file: "scripts/workflow/record.ts",
  },
  harness: {
    title: "개발 하네스", label: "workflow.ts",
    description: "개발 요청에서 승인된 범위에 따라 CLI를 실행하고 소스 검사와 검증, 독립 검토 결과를 작업 기록에 남깁니다.",
    id: "arch.development.authoring", file: "scripts/workflow.ts",
  },
};

export type SystemNode = keyof typeof systemNodes;

export type SystemPart = Target & { title: string; description: string };

export const systemParts: Record<SystemNode, readonly SystemPart[]> = {
  renderer: [
    { title: "대화 탭과 입력", description: "탭마다 선택한 대화와 초안, 읽던 위치를 유지합니다.", ...sourceOf("renderer") },
    { title: "메시지 표시", description: "응답과 실행 사건을 사용자 질문, 작업, 답변 블록으로 변환합니다.", id: "arch.chat.messages.projection", file: "src/chat/model/projection.ts" },
    { title: "활동 모니터", description: "현재 턴의 명령과 진행 상태, 사용량을 집계합니다.", id: "arch.chat.activity.projection", file: "src/activity/model/native-activity.ts" },
  ],
  main: [
    { title: "세션 관리", description: "앱 전체에서 세션 ID를 관리하고 같은 프로젝트의 동일 대화가 두 탭에서 열리지 않도록 예약합니다.", id: "arch.native.lifecycle", file: "src/session/main/session-registry.ts" },
    { title: "대화 복원", description: "탭이 선택한 대화를 Codex에서 확인하고 재개한 뒤 최신 20턴부터 읽습니다.", id: "arch.chat.sessions.restore", file: "src/session/main/conversations.ts" },
    { title: "턴 실행과 승인", description: "탭별 실행을 시작하고 승인 요청과 응답을 원래 연결에 전달합니다.", id: "arch.native.lifecycle", file: "src/session/main/native-lifecycle.ts" },
  ],
  engine: [
    { title: "프로세스 실행", description: "WWW가 설치된 Codex 실행 경로를 찾아 로컬 app-server를 시작합니다.", ...sourceOf("engine") },
    { title: "대화와 턴 요청", description: "WWW에서 새 대화, 재개, 입력 전송에 쓸 요청 인자를 구성합니다.", id: "arch.chat.sessions.requests", file: "src/codex/model/native-chat.ts" },
    { title: "연결과 종료", description: "탭에서 자식 프로세스와 통신 연결을 관리하고 이전 연결의 응답을 거릅니다.", id: "arch.native.lifecycle", file: "src/session/main/connection.ts" },
  ],
  storage: [
    { title: "프로젝트 목록", description: "등록 프로젝트와 기기별 폴더 연결을 조회합니다.", ...sourceOf("storage") },
    { title: "구조 지도", description: "앱에 포함된 SQLite에서 구조와 코드 선언을 읽습니다.", id: "arch.native.lifecycle", file: "src/node-map/main/node-map-store.ts" },
    { title: "활동 정보", description: "프로젝트와 대화별 리소스 정보를 보관합니다. 대화 본문은 Codex가 관리합니다.", id: "arch.native.resources", file: "src/activity/main/activity-ledger.ts" },
  ],
  records: [
    { title: "작업 원장", description: "작업 UUID별 요구, 권한, 수용 기준과 결과를 work.json에 연결합니다.", id: "arch.development.records.state", file: "scripts/workflow/work.ts" },
    { title: "실행 사건", description: "단계별 시작과 종료를 작업 UUID와 사건 ID로 기록합니다.", ...sourceOf("records") },
    { title: "검증 근거", description: "검사 당시 소스와 기준, 명령 결과를 함께 보존합니다.", id: "arch.development.evidence.verification", file: "scripts/workflow/evidence.ts" },
  ],
  harness: [
    { title: "역할과 모델 배정", description: "작업 단위의 모델과 입력, 쓰기 범위를 확인합니다.", id: "arch.development.execution", file: "scripts/workflow/model-allocation.ts" },
    { title: "구현과 검사", description: "허용된 작업의 실행과 검증 명령을 연결합니다.", id: "arch.development.execution", file: "scripts/workflow/run.ts" },
    { title: "독립 검토", description: "읽기 전용 검토 결과가 현재 소스와 수용 기준에 적용되는지 확인합니다.", id: "arch.development.review", file: "scripts/workflow/review.ts" },
  ],
  bridge: [],
  rpc: [],
};

function sourceOf(node: SystemNode): Target {
  const { id, file } = systemNodes[node];
  return { id, file };
}

export interface SystemRoute extends SystemPart {
  node: SystemNode;
  steps: readonly [SystemNode, string][];
}

const restoreSteps: SystemRoute["steps"] = [
  ["renderer", "저장한 대화를 선택합니다."], ["bridge", "선택한 프로젝트와 대화 ID를 전달합니다."],
  ["main", "다른 탭에서 사용 중인지 확인하고 대화를 예약합니다."], ["rpc", "thread/read와 thread/resume을 요청합니다."],
  ["engine", "Codex가 대화를 재개합니다."], ["rpc", "thread/turns/list로 최신 20턴을 읽습니다."],
  ["main", "저장 기록과 전환 중 도착한 사건을 정리합니다."], ["bridge", "현재 선택의 기록을 화면에 돌려줍니다."],
  ["renderer", "대화를 표시합니다. 과거 승인 요청은 다시 실행하지 않습니다."],
];

export const systemFlows: SystemRoute[] = [
  {
    title: "메시지 전송", node: "renderer", ...sourceOf("renderer"),
    description: "입력은 탭별 세션을 거쳐 Codex에 도착합니다. 응답은 여러 사건으로 나뉘어 돌아옵니다.",
    steps: [
      ["renderer", "현재 탭에서 질문을 보냅니다."], ["bridge", "허용된 IPC로 입력을 전달합니다."],
      ["main", "세션 ID로 요청을 분배하고 현재 대화를 확인합니다."], ["rpc", "turn/start를 전송합니다."],
      ["engine", "모델이 응답을 만들고 필요한 도구를 호출합니다."], ["rpc", "응답 조각과 작업 알림을 받습니다."],
      ["main", "세션과 대화를 확인해 사건 순서를 기록합니다."], ["bridge", "구독 중인 화면에 사건을 전달합니다."],
      ["renderer", "메시지와 작업 진행 상황을 갱신합니다."],
    ],
  },
  {
    title: "대화 복원", node: "main", id: "arch.chat.sessions.restore", file: "src/session/main/conversations.ts",
    description: "대화 본문은 Codex에서 가져옵니다. 앱 로컬 저장소는 프로젝트와 활동 정보를 관리합니다.",
    steps: restoreSteps,
  },
  {
    title: "개발 검증", node: "harness", ...sourceOf("harness"),
    description: "개발 요청에서 허용된 절차만 실행합니다. 검사가 끝나면 현재 기준과 독립 검토 결과를 함께 확인합니다.",
    steps: [
      ["engine", "권한 범위 안에서 개발 CLI를 호출합니다."], ["harness", "작업과 허용된 검증 명령을 확인합니다."],
      ["records", "검사 당시 소스와 결과를 보존합니다."], ["harness", "필수 기준이 충족되면 읽기 전용 검토를 수행합니다."],
      ["records", "검토 결과와 완료 여부를 기록합니다."], ["main", "연결된 작업판에서 원장과 검증 근거를 읽습니다."],
      ["bridge", "조회 결과를 전달합니다."], ["renderer", "작업 상태와 검사 결과를 표시합니다."],
    ],
  },
];

export const systemQuestions = [
  {
    title: "재개할 때 어떤 맥락을 보내나요?", node: "records",
    steps: [["records", "작업의 수용 기준과 판정을 읽습니다."], ["main", "작업판에서 미충족 항목을 우선 요약합니다."], ["rpc", "작업 맥락과 사용자 지시를 구분해 전달합니다."], ["engine", "연결된 작업 맥락과 함께 요청을 처리합니다."]],
    description: "연결한 작업판의 수용 기준은 필수 미충족·재검증 항목부터 1,500자 안에 요약합니다. 작업 정보는 사용자 지시와 분리해 전달합니다.",
    id: "arch.chat.work.panel", file: "src/work-panel/model/work-panel.ts",
  },
  {
    title: "모델은 어떻게 정하나요?", node: "harness",
    steps: [["engine", "개발 절차를 호출합니다."], ["harness", "단계와 작업 위험에 맞는 배정을 확인합니다."], ["records", "요청한 모델과 관측한 모델을 구분해 남깁니다."]],
    description: "대화 탭의 모델 선택과 별도로 개발 단계에서는 작업 종류와 위험도에 따라 모델을 배정합니다. 비용과 성공률에 따른 자동 최적화는 설계 후보입니다.",
    id: "arch.development.execution", file: "scripts/workflow/model-allocation.ts",
  },
  {
    title: "여러 탭에서 같은 대화를 실행할 수 있나요?", node: "main",
    steps: [["renderer", "탭에서 대화를 선택합니다."], ["bridge", "세션과 대화 ID를 보냅니다."], ["main", "동일 프로젝트와 대화의 기존 소유권 및 예약을 확인합니다."], ["bridge", "이미 사용 중이면 열기를 거절합니다."], ["renderer", "기존 선택을 유지하고 이유를 표시합니다."]],
    description: "세션 레지스트리가 작업 공간과 스레드 ID를 함께 확인합니다. 다른 탭이 소유하거나 예약한 대화는 동시에 실행할 수 없습니다.",
    id: "arch.native.lifecycle", file: "src/session/main/session-registry.ts",
  },
  {
    title: "중단한 대화는 어떻게 복원하나요?", node: "renderer",
    steps: restoreSteps,
    description: "Codex에서 읽은 공개 이력과 전환 중 도착한 사건을 합쳐 대화를 복원합니다. 이전 승인 요청을 다시 실행하지 않습니다.",
    id: "arch.chat.sessions.restore", file: "src/session/main/conversations.ts",
  },
  {
    title: "구현 결과는 누가 검증하나요?", node: "harness",
    steps: [["harness", "승인된 명령으로 필수 기준을 검사합니다."], ["records", "소스와 기준에 검사 결과를 연결합니다."], ["harness", "별도 읽기 전용 검토에서 근거를 검토합니다."], ["records", "현재 적용 가능한 검증과 검토로 완료를 판단합니다."]],
    description: "검증 명령의 결과와 별도 읽기 전용 검토를 수용 기준에 대조합니다. 구현자의 완료 선언만으로 작업이 수용되지는 않습니다.",
    id: "arch.development.review", file: "scripts/workflow/review.ts",
  },
] satisfies SystemRoute[];

export function systemSource(structure: SourceIndex, target: Target) {
  const node = structure.nodes.find(entry => entry.id === target.id);
  const file = structure.declarations.find(entry => entry.nodeId === target.id && entry.file === target.file);
  return node && file ? { id: node.id, title: node.title, file: file.file } : null;
}
