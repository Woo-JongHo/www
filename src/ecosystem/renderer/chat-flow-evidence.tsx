/**
 * @architecture arch.blueprint.view
 * @implements RESP-BLUEPRINT-VIEW
 */
import { useMemo } from "react";
import { createArchitectureTree, type TreeData } from "../model/architecture-tree";

interface EvidenceProps {
  architecture: TreeData;
  id: string;
  onLocate: (id: string) => void;
}

export function ChatFlowEvidence({ architecture, id, onLocate }: EvidenceProps) {
  const tree = useMemo(() => createArchitectureTree(architecture), [architecture]);
  const evidence = useMemo(() => {
    const node = architecture.structure.nodes.find(entry => entry.id === id);
    if (!node) return null;
    const incoming = tree.connectionGroups(id).filter(group => !group.outgoing);
    return { node, incoming, ...tree.summary(id) };
  }, [architecture, tree, id]);

  if (!evidence) return <section className="cf-evidence" role="status">
    현재 구조 지도에서 <code>{id}</code>의 근거를 찾을 수 없습니다.
  </section>;

  const { node, components, requirements, declarations, tests, incoming } = evidence;
  return <section className="cf-evidence" key={id} aria-label="코드와 검증 근거">
    <h3>{node.title}</h3>
    <p>{node.description}</p>
    <button type="button" onClick={() => onLocate(id)}>기능·책임 지도에서 보기 ↗</button>
    <p><code>{id}</code>{components.length > 0 && " · 하위 책임 포함"}</p>
    <details>
      <summary>요구사항 {requirements.length}건</summary>
      {requirements.map(item => <p key={item.id}>
        <strong>{item.id}</strong> {item.description}<br/>
        <code>{item.file}:{item.line}</code>
      </p>)}
      {!requirements.length && <p>연결된 요구사항이 없습니다.</p>}
    </details>
    <details>
      <summary>구현 선언 {declarations.length}건</summary>
      {declarations.map(item => <p key={item.file}>
        <code>{item.file}:{item.line}</code>
      </p>)}
      {!declarations.length && <p>연결된 구현 선언이 없습니다.</p>}
    </details>
    <details>
      <summary>테스트 선언 {tests.length}건 · 실행 결과 미확인</summary>
      <p>요구사항에 연결된 테스트입니다. 이 지도에는 실행 결과가 포함되지 않습니다.</p>
      {tests.map(item => <p key={item.file}>
        <code>{item.file}:{item.line}</code>
      </p>)}
    </details>
    <details>
      <summary>직접 참조하는 다른 책임 {incoming.length}개</summary>
      <p>코드의 정적 참조로 찾은 변경 영향 후보입니다. 타입 전용 참조도 포함합니다.</p>
      {incoming.map(({ target, refs }) => <details key={target.id}>
        <summary>{target.title} · {refs.length}건</summary>
        {refs.map(({ edge }) => <p key={edge.id}>
          {edge.mode === "type" ? "타입 전용" : edge.mode === "mixed" ? "실행과 타입" : "실행 코드"}
          <br/><code>{edge.from}:{edge.line} → {edge.to}</code>
        </p>)}
        <button type="button" onClick={() => onLocate(target.id)}>{target.title} 위치 보기 ↗</button>
      </details>)}
    </details>
  </section>;
}
