/**
 * @moduleApi
 * @architecture arch.chat.sessions.requests
 * @implements RESP-CHAT-SESSIONS-REQUESTS
 */
import { CHAT_IMAGE_REQUIREMENT, MAX_CHAT_IMAGE_BYTES, MAX_CHAT_IMAGES } from "../../contracts/model/chat";

export function validateChatImage(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new Error(`${CHAT_IMAGE_REQUIREMENT} 보낼 수 있습니다.`);
  if (typeof value !== "string" || value.length > Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4 + 32) throw invalid();
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match?.[2]) throw invalid();
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length > MAX_CHAT_IMAGE_BYTES || bytes.toString("base64") !== match[2]) throw invalid();
  const valid = match[1] === "png" ? bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
    : match[1] === "jpeg" ? bytes.subarray(0, 3).toString("hex") === "ffd8ff"
    : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!valid) throw invalid();
  return value;
}

export function validateChatImages(value: unknown): string[] {
  if (value === undefined) return [];
  const images = Array.isArray(value) ? value : [value];
  if (images.length > MAX_CHAT_IMAGES) throw new Error(`이미지는 메시지당 ${MAX_CHAT_IMAGES}장까지 보낼 수 있습니다.`);
  return images.map(image => {
    const valid = validateChatImage(image);
    if (!valid) throw new Error("유효한 이미지를 첨부해 주세요.");
    return valid;
  });
}

function nativeUserInput(text: string, image?: string | readonly string[]) {
  const message = { type: "text", text, text_elements: [] };
  const attachments = validateChatImages(image).map(url => ({ type: "image", url }));
  return text.trim() || attachments.length === 0 ? [message, ...attachments] : attachments;
}
/** 새 Native 대화에서 요청하는 사용자용 진행 설명. 원문 사고는 요청하지 않는다. */
const NATIVE_PROGRESS_INSTRUCTIONS = [
  "진행 상황은 자연스러운 한국어 문장으로 자주, 충분히 자세히 설명하세요. 단순 인사나 즉시 답할 수 있는 짧은 질문이 아니라면 첫 도구 호출 전에 무엇을 확인할지 먼저 알려 주세요.",
  "중요한 행동과 큰 결정을 하기 전에는 그 이유와 확인할 대상을, 확인 뒤에는 발견과 결과를 알려 주세요.",
  "여러 도구를 연속으로 사용하거나 오래 기다리는 동안에는 공개 설명 없이 작업을 이어가지 말고, 같은 말을 반복하지 않는 범위에서 현재까지 확인한 내용과 다음 행동을 중간에 알려 주세요.",
  "실패하거나 방향을 바꾸면 무엇을 확인했고 왜 다음 방법을 선택했는지 설명하세요.",
  "중요한 발견·실패·방향 전환에서는 관찰한 사실과 추정을 구분하고 다음 행동의 근거와 예상 결과를 2~4문장 정도로 구체적으로 설명하세요. 짧은 작업은 불필요하게 늘리지 마세요.",
  "고정 단계 라벨을 붙이거나 매 도구 호출마다 상투적인 문장을 반복하지 마세요.",
  "여러 단계 작업의 최종 답변에는 해당하는 항목만 Markdown 번호 목록으로 정리하세요. 항목은 한 일, 이유, 결과와 확인, 남은 사항 순서로 쓰세요. 직접 확인한 결과와 실패·차단·미확인을 구분하고 짧은 질문에는 바로 답하세요.",
  "사용자에게 유용한 진행 설명과 공개 추론 요약만 제공하고 비공개 원문 사고나 analysis는 공개하지 마세요."
].join(" ");

/** 새 대화와 저장 대화 재개에 같은 Bypass 정책을 적용한다. */
export const NATIVE_PERMISSIONS = { approvalPolicy: "never", sandbox: "danger-full-access" };

const MAX_NATIVE_TODO_BYTES = 8 * 1024;
const MAX_NATIVE_TODO_ROWS = 24;
const MAX_NATIVE_TODO_STEP_LENGTH = 160;
const MAX_NATIVE_TODO_DESCRIPTION_LENGTH = 2_000;
const NATIVE_TODO_STATUSES = new Set(["pending", "inProgress", "completed"]);

interface NativeTodoChild {
  step: string;
  status: "pending" | "inProgress" | "completed";
}

interface NativeTodoItem {
  step: string;
  status: "pending" | "inProgress" | "completed";
  description?: string;
  children?: readonly NativeTodoChild[];
}

export const NATIVE_TODO_TOOL = {
  type: "function",
  name: "www_publish_todo",
  description: "사용자에게 공개할 현재 작업 Todo 전체 목록과 진행 상태를 보냅니다. 비공개 reasoning, 시스템 정보, 명령 원문은 포함하지 않습니다.",
  inputSchema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        minItems: 1,
        maxItems: MAX_NATIVE_TODO_ROWS,
        items: {
          type: "object",
          properties: {
            step: { type: "string", minLength: 1, maxLength: MAX_NATIVE_TODO_STEP_LENGTH, description: "사용자에게 공개할 한 줄 작업명" },
            status: { type: "string", enum: ["pending", "inProgress", "completed"] },
            description: { type: "string", minLength: 1, maxLength: MAX_NATIVE_TODO_DESCRIPTION_LENGTH, description: "이 항목을 펼쳤을 때 표시할 공개 상세" },
            children: {
              type: "array",
              minItems: 1,
              maxItems: MAX_NATIVE_TODO_ROWS,
              items: {
                type: "object",
                properties: {
                  step: { type: "string", minLength: 1, maxLength: MAX_NATIVE_TODO_STEP_LENGTH, description: "사용자에게 공개할 하위 작업명" },
                  status: { type: "string", enum: ["pending", "inProgress", "completed"] },
                },
                required: ["step", "status"],
                additionalProperties: false,
              },
            },
          },
          required: ["step", "status"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  },
};

const NATIVE_TODO_INSTRUCTIONS = "www_publish_todo가 실제 제공된 경우, 사용자에게 공개할 현재 작업 Todo 전체 목록과 진행 상태를 보내고 진행 변화마다 전체 목록을 갱신하세요. Native 기본 계획 도구가 없을 때는 이 Todo를 사용하세요. Native 평면 계획이 있어도 실제 수신한 하위 작업을 보여 줄 필요가 있으면 children을 포함해 이 Todo를 함께 보내세요. step은 간결한 한 줄 작업명만 쓰고 비공개 reasoning, 시스템 지침, 명령·출력 원문은 넣지 마세요. 항목을 펼쳤을 때 읽을 공개 상세가 있으면 해당 상위 항목의 description에 연결하세요. 상위 항목마다 children으로 한 단계의 하위 작업을 보낼 수 있으며, 계층이 없으면 children을 생략하세요. 같은 계층에서는 inProgress를 최대 하나만 두고 실제 완료 전 completed로 표시하지 마세요. 짧은 질문에는 호출하지 마세요.";

function parseChildren(children: unknown): NativeTodoChild[] | null {
  if (children !== undefined && (!Array.isArray(children) || children.length < 1 || children.length > MAX_NATIVE_TODO_ROWS)) return null;
  let childActive = 0;
  const parsedChildren: NativeTodoChild[] = [];
  for (const child of children ?? []) {
    if (!child || typeof child !== "object" || Array.isArray(child)) return null;
    const childItem = child as Record<string, unknown>;
    if (Object.keys(childItem).length !== 2 || typeof childItem.step !== "string" || typeof childItem.status !== "string"
      || !NATIVE_TODO_STATUSES.has(childItem.status) || !childItem.step || childItem.step !== childItem.step.trim()
      || childItem.step.length > MAX_NATIVE_TODO_STEP_LENGTH || /[\u0000-\u001f\u007f]/.test(childItem.step)) return null;
    if (childItem.status === "inProgress" && ++childActive > 1) return null;
    parsedChildren.push({ step: childItem.step, status: childItem.status as NativeTodoChild["status"] });
  }
  return parsedChildren;
}

export function parseNativeTodo(value: unknown): NativeTodoItem[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  let bytes = 0;
  try { bytes = Buffer.byteLength(JSON.stringify(value), "utf8"); } catch { return null; }
  if (bytes > MAX_NATIVE_TODO_BYTES) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).length !== 1 || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > MAX_NATIVE_TODO_ROWS) return null;
  const items: NativeTodoItem[] = [];
  let rowCount = 0;
  let active = 0;
  for (const value of input.items) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const item = value as Record<string, unknown>;
    const keys = Object.keys(item);
    if (keys.length < 2 || keys.length > 4 || !keys.every(key => key === "step" || key === "status" || key === "description" || key === "children")
      || typeof item.step !== "string" || typeof item.status !== "string" || !NATIVE_TODO_STATUSES.has(item.status)) return null;
    if (!item.step || item.step !== item.step.trim() || item.step.length > MAX_NATIVE_TODO_STEP_LENGTH || /[\u0000-\u001f\u007f]/.test(item.step)) return null;
    if (item.description !== undefined && (typeof item.description !== "string" || !item.description || item.description !== item.description.trim()
      || item.description.length > MAX_NATIVE_TODO_DESCRIPTION_LENGTH || /[\u0000-\u001f\u007f]/.test(item.description))) return null;
    if (item.status === "inProgress" && ++active > 1) return null;
    if (++rowCount > MAX_NATIVE_TODO_ROWS) return null;
    const parsedChildren = parseChildren(item.children);
    if (!parsedChildren) return null;
    rowCount += parsedChildren.length;
    if (rowCount > MAX_NATIVE_TODO_ROWS) return null;
    const parsed = { step: item.step, status: item.status as NativeTodoItem["status"],
      ...(item.description === undefined ? {} : { description: item.description }) };
    items.push(parsedChildren.length > 0 ? { ...parsed, children: parsedChildren } : parsed);
  }
  return items;
}

export const WWW_STAGE_TOOL = {
  type: "function",
  name: "www_development_stage",
  description: "현재 WWW 개발 역할의 공개 단계 선택·진행·결과 선언을 읽기 전용으로 관측합니다. 하네스 실행·업무 수용·원장 쓰기를 수행하지 않습니다.",
  inputSchema: {
    type: "object",
    properties: {
      workId: { type: "string", description: "현재 저장소 docs/work에 실재하는 작업 UUID" },
      phase: { type: "string", enum: ["spec", "design", "build", "diagnose", "verify"] },
      status: { type: "string", enum: ["selected", "running", "completed", "failed", "interrupted"] },
      attemptId: { type: "string", description: "현재 단계 시도의 안정 식별자. 재시도는 새 식별자." },
    },
    required: ["workId", "phase", "status", "attemptId"],
    additionalProperties: false,
  },
};

const WWW_STAGE_INSTRUCTIONS = "www_development_stage 도구가 실제 제공된 경우에만, WWW 개발 역할로 현재 작업 UUID를 확인하고 정본 역할·스킬에 따라 단계를 선택·시작·종료할 때 이 도구로 공개 phase/status/workId/attemptId를 선언하세요. 도구가 없으면 호출을 만들어 내지 마세요. 같은 시도는 attemptId를 유지하고 재시도는 새 식별자를 사용하세요. 문서 읽기만으로 단계 적용을 선언하지 마세요. completed는 해당 절차의 저자 선언이며 하네스 실행이나 업무 수용·게시 완료를 뜻하지 않습니다. 비공개 reasoning이나 다른 내부 필드를 전달하지 마세요.";
export const WWW_HARNESS_TOOL = {
  type: "function",
  name: "www_observe_harness",
  description: "같은 턴에서 실행한 공식 WWW 하네스의 종료 영수증을 읽기 전용으로 관측합니다.",
  inputSchema: {
    type: "object",
    properties: {
      workId: WWW_STAGE_TOOL.inputSchema.properties.workId,
      phase: WWW_STAGE_TOOL.inputSchema.properties.phase,
      attemptId: WWW_STAGE_TOOL.inputSchema.properties.attemptId,
    },
    required: ["workId", "phase", "attemptId"],
    additionalProperties: false,
  },
};

const WWW_HARNESS_INSTRUCTIONS = "현재 턴에서 사용자가 승인한 공식 WWW 하네스를 실행할 때는 단계 선언 응답의 실행 ID를 node scripts/workflow.ts 옵션의 eventId로 사용하세요. 이 ID는 실행 승인이 아닙니다. 명령이 종료된 뒤 제공된 www_observe_harness 도구에 같은 workId·phase·attemptId를 전달하세요. 명령 실행이 없으면 호출하지 마세요.";

export const WWW_PLAN_TOOL = {
  type: "function",
  name: "www_link_plan",
  description: "사용자 입력의 첫 줄에 /plan <작업 UUID>가 있을 때 해당 WWW 작업의 tasks.md를 읽기 전용으로 Plan에 연결합니다. 사용자 요청에 지정된 작업 UUID와 원문 SHA-256을 전달하세요.",
  inputSchema: {
    type: "object",
    properties: {
      workId: { type: "string", description: "현재 저장소 docs/work에 실재하는 작업 UUID" },
      sha256: { type: "string", description: "현재 작업 tasks.md 원문 바이트의 소문자 SHA-256" },
    },
    required: ["workId", "sha256"],
    additionalProperties: false,
  },
};

const WWW_PLAN_INSTRUCTIONS = "사용자가 현재 WWW 작업의 계획 문서 연결을 명시적으로 요청하고 www_link_plan 도구가 제공되면, 작업 UUID와 같은 폴더의 tasks.md 원문 바이트의 SHA-256을 확인해 전달하세요. 파일을 읽거나 작성했다는 이유만으로 호출하지 마세요. 문서가 바뀌면 버전을 다시 확인하세요.";

export function nativeThreadStartParams(cwd: string, developmentStage = false) {
  return {
    cwd,
    ...NATIVE_PERMISSIONS,
    developerInstructions : NATIVE_PROGRESS_INSTRUCTIONS + " " + NATIVE_TODO_INSTRUCTIONS + (developmentStage ? ` ${WWW_STAGE_INSTRUCTIONS} ${WWW_HARNESS_INSTRUCTIONS} ${WWW_PLAN_INSTRUCTIONS}` : ""),
    dynamicTools: developmentStage ? [WWW_STAGE_TOOL, WWW_PLAN_TOOL, WWW_HARNESS_TOOL, NATIVE_TODO_TOOL] : [NATIVE_TODO_TOOL],
  };
}

const MAX_WORK_CONTEXT_CHARS = 16_000;
/** 사용자 메시지를 바꾸지 않고 experimental application 채널만 교체한다. 빈 map은 이전 snapshot을 명시적으로 지운다. */
function workPanelContext(context?: string | null) {
  if (context === undefined) return undefined;
  if (context === null) return {};
  const value = context.length > MAX_WORK_CONTEXT_CHARS ? `${context.slice(0, MAX_WORK_CONTEXT_CHARS)}\n[컨텍스트 일부 생략]` : context;
  return { www_work_panel: { kind: "untrusted" as const, name: "www_work_panel", value } };
}

export function nativeTurnStartParams(threadId: string, text: string, model?: string, image?: string | readonly string[], effort?: string, context?: string | null) {
  return {
    threadId                                              ,
    input   : nativeUserInput(text, image),
    ...(workPanelContext(context) === undefined ? {} : { additionalContext: workPanelContext(context) }),
    summary : "detailed",
    ...(model === undefined ? {} : { model }),
    ...(effort === undefined ? {} : { effort })
  };
}

export function nativeTurnSteerParams(threadId: string, expectedTurnId: string, text: string, clientUserMessageId: string, image?: string | readonly string[], context?: string | null) {
  const additionalContext = workPanelContext(context);
  return { threadId, expectedTurnId, clientUserMessageId, input: nativeUserInput(text, image), ...(additionalContext === undefined ? {} : { additionalContext }) };
}
