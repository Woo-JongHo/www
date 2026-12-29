/**
 * 파일 변경 승인이 필요한 채팅 한 건의 설계 흐름. 관측 결과와 분리한다.
 * @architecture arch.blueprint.ecosystem
 * @implements RESP-BLUEPRINT-ECOSYSTEM
 */
export const roles = ["사용자", "WWW 채팅", "Codex", "작업 공간"];
export const phases = ["요청 입력", "맥락 연결", "작업 계획", "승인 판단", "변경 실행", "결과 확인"];
export const questions = [
  ["책임", "누가 변경을 결정하고 실행하나요?"],
  ["데이터", "어떤 정보가 전달되나요?"],
  ["권한", "사용자 승인이 필요한 곳은 어디인가요?"],
  ["저장", "기록은 어디에 남나요?"],
  ["예외", "거절하거나 실패하면 어떻게 되나요?"],
  ["검증", "어떤 테스트가 연결되어 있나요?"],
  ["영향", "어떤 코드가 이 기능을 참조하나요?"],
];

export const stores = {
  memory: ["앱 메모리", "탭별 초안과 전송 상태는 앱을 종료하면 사라집니다."],
  catalog: ["SQLite", "프로젝트 목록에서 작업 폴더를 찾습니다. 대화 본문은 Native에서 조회합니다."],
  history: ["Native 원장", "저장한 대화를 선택하면 같은 스레드를 다시 엽니다."],
  disk: ["파일 시스템", "작업 폴더의 README를 읽고 허용된 변경을 씁니다."],
  git: ["Git", "변경 내역을 비교할 수 있습니다. 파일 수정만으로 커밋되지는 않습니다."],
};

interface FlowNode {
  key: string;
  title: string;
  caption: string;
  phase: number;
  role: number;
  owner: string;
  requirement: string;
  questions: number[];
  storage: Partial<Record<keyof typeof stores, string>>;
  steps: [string, string][];
  exception: string;
}

export const flow: FlowNode[] = [
  {
    key: "input", title: "수정 요청", caption: "README 설치 안내", phase: 0, role: 0,
    owner: "arch.chat.composer", requirement: "CHAT-INPUT-01", questions: [2, 4, 5],
    storage: { memory: "초안 보관", catalog: "프로젝트 조회" },
    steps: [
      ["작업 폴더 확인", "현재 탭에서 README가 속한 프로젝트를 확인합니다."],
      ["요청 작성", "텍스트를 입력하거나 이미지만 첨부해도 됩니다."],
      ["첨부 검사", "PNG·JPEG·WebP를 최대 8장, 한 장당 8 MiB까지 받습니다."],
      ["전송", "빈 요청을 막고 전송 중에는 같은 요청을 다시 보내지 않습니다."],
      ["접수 확인", "전송 중·접수됨·실패를 구분합니다. 접수는 파일 변경 완료를 뜻하지 않습니다."],
    ],
    exception: "전송 실패 시 원문과 새 초안을 함께 보존합니다. 복원해도 자동으로 재전송하지 않습니다.",
  },
  {
    key: "thread", title: "대화 연결", caption: "탭과 스레드", phase: 1, role: 1,
    owner: "arch.chat.sessions.restore", requirement: "CHAT-HISTORY-01", questions: [2, 4],
    storage: { catalog: "프로젝트 확인", history: "저장 대화 조회", memory: "탭 소유 확인" },
    steps: [["프로젝트 확인", "탭에 연결된 작업 폴더를 확인합니다."], ["스레드 선택", "새 대화를 시작하거나 저장 대화를 명시적으로 엽니다."], ["요청 전달", "해당 세션의 Native 연결에 요청을 전달합니다."]],
    exception: "동일 프로젝트의 같은 스레드를 다른 탭에 중복으로 열지 않습니다.",
  },
  {
    key: "plan", title: "변경안 작성", caption: "설치 절차 추가", phase: 2, role: 2,
    owner: "arch.native.transport", requirement: "CHAT-OBSERVE-01", questions: [1, 2, 4],
    storage: { disk: "README 읽기" },
    steps: [["요청 해석", "설치 방법을 추가할 문서를 찾습니다."], ["문맥 확인", "프로젝트 안내와 기존 문단을 대조합니다."], ["변경안 준비", "추가할 내용을 정합니다. WWW에서 확인할 수 있는 근거는 공개된 사건과 전송 경계입니다."]],
    exception: "공개되지 않은 내부 계획은 관측된 실행으로 표시하지 않습니다.",
  },
  {
    key: "prompt", title: "승인 요청 표시", caption: "제공된 대상 정보", phase: 3, role: 1,
    owner: "arch.native.protocol", requirement: "CHAT-APPROVAL-01", questions: [1, 2, 3, 5],
    storage: { memory: "승인 요청 대기" },
    steps: [["요청 구분", "지원하는 파일 변경 요청인지 확인합니다."], ["세션 연결", "원래 요청 ID에 세션별 승인 토큰을 연결합니다."], ["내용 표시", "요청한 탭에서 제공된 경로를 표시합니다. 경로가 없으면 ‘대상 파일 미제공’으로 안내합니다."]],
    exception: "지원하지 않는 요청에는 임의로 승인 응답을 만들지 않습니다.",
  },
  {
    key: "decision", title: "승인 검토", caption: "승인 또는 거절", phase: 3, role: 0,
    owner: "arch.chat.sessions.requests", requirement: "CHAT-APPROVAL-01", questions: [1, 3, 5],
    storage: { memory: "승인 응답 상태" },
    steps: [["범위 검토", "제공된 대상 정보를 확인합니다. 승인 요약에는 변경 전후 내용이 포함되지 않습니다."], ["결정", "승인하면 해당 변경을 시도하고 거절하면 적용하지 않습니다."], ["응답 확인", "원래 요청에 한 번만 답하고 해결 알림을 기다립니다."]],
    exception: "전달이 불확실한 응답은 새 연결에서 자동으로 다시 보내지 않습니다.",
  },
  {
    key: "apply", title: "수정 실행", caption: "승인한 범위", phase: 4, role: 2,
    owner: "arch.native.lifecycle", requirement: "CHAT-OBSERVE-01", questions: [1, 3, 4, 5],
    storage: { disk: "변경 요청" },
    steps: [["승인 확인", "허용된 요청만 실행 경로로 이동합니다."], ["변경 시도", "Codex가 해당 작업 폴더에서 수정을 시도합니다."], ["결과 수신", "Native에서 알린 성공 또는 오류를 확인합니다."]],
    exception: "승인은 쓰기 성공을 보장하지 않습니다. 실패한 작업은 실행 결과에서 구분합니다.",
  },
  {
    key: "file", title: "README", caption: "설치 문단 반영", phase: 4, role: 3,
    owner: "arch.chat.messages.execution", requirement: "CHAT-OBSERVE-01", questions: [2, 4, 5],
    storage: { disk: "파일 쓰기", git: "변경 비교 가능" },
    steps: [["기존 문서", "설치 안내가 들어갈 위치를 정합니다."], ["문단 반영", "작업 폴더에 변경을 기록합니다."], ["결과 대조", "변경 내역이 제공되면 실제 문서와 비교합니다. 내역이 없으면 파일을 직접 확인합니다."]],
    exception: "파일 쓰기가 실패하면 수정 완료로 간주하지 않습니다. 커밋과 게시는 별도 작업입니다.",
  },
  {
    key: "response", title: "결과 표시", caption: "요청한 탭", phase: 5, role: 1,
    owner: "arch.chat.messages.projection", requirement: "CHAT-OBSERVE-01", questions: [2, 4, 5],
    storage: { history: "대화 기록 조회", memory: "탭별 표시" },
    steps: [["사건 수신", "실행 사건과 답변을 구별합니다."], ["대화 대조", "프로젝트와 세션, 해당 턴을 확인합니다."], ["화면 갱신", "원래 요청한 대화에 결과를 표시합니다."]],
    exception: "다른 탭의 출력이나 지난 연결에서 늦게 도착한 사건을 현재 요청에 섞지 않습니다.",
  },
  {
    key: "check", title: "변경 확인", caption: "결과와 후속 요청", phase: 5, role: 0,
    owner: "arch.chat.messages.reading", requirement: "CHAT-RENDER-01", questions: [1, 2],
    storage: { disk: "문서 확인", git: "차이 검토 가능" },
    steps: [["상태 확인", "실행 성공과 실패 여부를 살펴봅니다."], ["내용 대조", "README에 요청한 설치 절차가 반영됐는지 비교합니다."], ["후속 결정", "더 필요한 내용은 같은 대화에서 요청합니다."]],
    exception: "문서 변경만으로 설치 절차의 실제 동작까지 검증되지는 않습니다.",
  },
];

export const transfers = [
  ["input", "thread", "요청 본문과 첨부", "작업 폴더와 유효한 입력을 확인한 후 현재 탭에서 보냅니다."],
  ["thread", "plan", "turn/start", "선택한 스레드에서 새 턴을 시작합니다."],
  ["plan", "prompt", "파일 변경 승인 요청", "요청 ID가 전달됩니다. 대상 경로는 생략될 수 있습니다."],
  ["prompt", "decision", "승인 요청 요약", "제공된 대상 정보를 검토합니다. 변경 전후 내용은 별도로 확인합니다."],
  ["decision", "apply", "승인 응답", "해당 세션의 원래 요청 ID로 응답합니다."],
  ["apply", "file", "파일 변경", "허용 범위에서 수정합니다. 쓰기 실패는 오류로 전달됩니다."],
  ["file", "response", "변경 결과", "Native의 알림을 통해 해당 탭에 표시합니다."],
  ["response", "check", "답변과 실행 내역", "사용자가 실제 결과를 확인합니다."],
  ["decision", "response", "거절 응답", "파일 변경을 건너뜁니다. 거절했다고 전체 턴이 종료되지는 않습니다."],
] as const;

export type Store = keyof typeof stores;
export function matchesFlow(node: FlowNode, question: number, store?: Store) {
  return (!store || !!node.storage[store]) && (!question || question >= 6 || node.questions.includes(question));
}
