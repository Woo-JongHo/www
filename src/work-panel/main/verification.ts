/**
 * 검증 원문 조회 전후에 대화와 패널의 작업 연결이 유지되는지 확인한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { readWorkVerificationArtifact } from "../../dashboard/main/dashboard";
import { workPanelProject } from "./work-panel-session";
import type { WorkPanelSnapshot } from "../model/work-panel";
import type { RegisterChannel } from "../../bridge/main/channels";

interface PanelSelection {
  root: string;
  threadId: string | null;
  binding: WorkPanelSnapshot | null;
  bindingEpoch: number;
}

export function registerVerificationRead(
  handle: RegisterChannel,
  assertSelection: (expected: unknown) => void,
  selection: () => PanelSelection,
  read = readWorkVerificationArtifact,
) {
  handle("verification:artifact", async (_event, expected, input) => {
    assertSelection(expected);
    const { root, binding, bindingEpoch } = selection();
    const valid = () => {
      const current = selection();
      return binding?.state === "available" && binding.threadId === current.threadId
        && current.root === root && current.bindingEpoch === bindingEpoch && current.binding?.state === "available"
        && current.binding.workId === binding.workId && current.binding.threadId === binding.threadId;
    };
    if (!valid() || !input || typeof input !== "object" || Array.isArray(input)
      || !("threadId" in input) || input.threadId !== binding?.threadId
      || !("workId" in input) || typeof input.workId !== "string" || input.workId !== binding?.workId
      || !("attemptId" in input) || typeof input.attemptId !== "string"
      || !("path" in input) || typeof input.path !== "string") {
      throw new Error("현재 대화에 연결된 작업의 검증 원문만 읽을 수 있습니다.");
    }
    const result = await read(workPanelProject(root), input.workId, input.attemptId, input.path);
    assertSelection(expected);
    if (!valid()) throw new Error("검증 원문을 읽는 동안 대화의 작업이 바뀌었습니다.");
    return result;
  });
}
