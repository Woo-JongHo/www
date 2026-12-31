/**
 * @moduleApi
 * @architecture arch.blueprint.view
 * @implements RESP-BLUEPRINT-VIEW
 */
import { useMemo, useState } from "react";
import type { WwwMapSnapshot } from "../../shared";
import { architectureConnections, architectureFolders } from "../model/architecture";

export function CodeMapView({ architecture }: { architecture: WwwMapSnapshot }) {
  const folders = useMemo(() => architectureFolders(architecture), [architecture]);
  const [selected, setSelected] = useState("");
  const connections = selected ? architectureConnections(architecture, selected) : [];
  return <section className="code-map" aria-label="Code Map 파일 탐색">
    <header><h2>WWW 파일과 정적 참조</h2><p>빌드에 포함된 WWW snapshot · <code title={architecture.digest}>{architecture.digest.slice(0, 12)}</code></p>
      <p>분석 범위: {architecture.scope}</p><p>정적 모듈 참조이며 실행 순서나 호출 추적이 아닙니다. 외부 패키지와 분석 범위 밖 파일은 제외됩니다.</p></header>
    <div className="code-map-content"><nav aria-label="소스 폴더" className="code-map-tree">
      {folders.map(folder => <Folder key={folder.path} folder={folder} selected={selected} onSelect={setSelected}/>)}
    </nav><section className="code-map-detail" aria-label="파일 참조 상세">
      {selected ? <><h3>선택한 파일</h3><code data-testid="code-map-selected">{selected}</code>
        {[true, false].map(outgoing => <section key={String(outgoing)} aria-label={outgoing ? "참조하는 파일" : "이 파일을 참조하는 파일"}>
          <h4>{outgoing ? "참조하는 파일 →" : "← 이 파일을 참조"}</h4>
          {connections.filter(entry => entry.outgoing === outgoing).map(({ edge, node }) => <div key={edge.id} className={`code-map-reference ${edge.mode === "type" ? "is-type" : ""}`}>
            <button onClick={() => setSelected(node.file)}>{node.file}</button><span>{edge.mode === "type" ? "타입 전용" : edge.mode === "mixed" ? "값과 타입" : "값"} · {edge.syntax} · {edge.from}:{edge.line}</span><pre>{edge.statement}</pre>
          </div>)}
          {!connections.some(entry => entry.outgoing === outgoing) && <p>분석 범위에 참조가 없습니다.</p>}
        </section>)}
      </> : <p>폴더를 펼치고 파일을 선택하세요.</p>}
    </section></div>
  </section>;
}

type FolderData = ReturnType<typeof architectureFolders>[number];
function Folder({ folder, selected, onSelect }: { folder: FolderData; selected: string; onSelect: (file: string) => void }) {
  return <details open={folder.path === "src"}><summary>{folder.name}</summary><div className="code-map-folder">
    {folder.children.map(child => <Folder key={child.path} folder={child} selected={selected} onSelect={onSelect}/>)}
    {folder.files.map(file => <button key={file} data-file-path={file} aria-pressed={selected === file} onClick={() => onSelect(file)}>{file.split("/").at(-1)}</button>)}
  </div></details>;
}
