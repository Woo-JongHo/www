/**
 * @architecture arch.blueprint.view
 * @implements RESP-BLUEPRINT-VIEW
 */
import { useState } from "react";
import type { HealthHistory } from "../../shared";

type Entry = HealthHistory["entries"][number];
type Props = {
  history : HealthHistory | undefined;
  loading : boolean;
  error   : string | null;
  refresh : () => void;
};

function label(id: string) {
  return id === "working" ? "작업본" : id.slice(0, 8);
}

function Delta({ score, base }: { score: number; base?: number }) {
  if (base === undefined) return <span className="health-change">비교 없음</span>;
  const difference = Number((score - base).toFixed(2));
  if (difference === 0) return <span className="health-change">유지</span>;
  return difference > 0
    ? <span className="health-change is-better">개선 +{difference.toFixed(2)}</span>
    : <span className="health-change is-worse">악화 {difference.toFixed(2)}</span>;
}

function Trend({ entries, selected, choose }: { entries: readonly Entry[]; selected: Entry; choose: (id: string) => void }) {
  const start  = Math.max(0, Math.min(entries.indexOf(selected) - 10, entries.length - 24));
  const points = entries.slice(start, start + 24).reverse();
  const low    = Math.max(0, Math.floor(Math.min(...points.map(entry => entry.total))) - 1);
  const high   = Math.min(100, Math.ceil(Math.max(...points.map(entry => entry.total))) + 1);
  return <div className="health-trend">
    <div>점수 추이 · {points.length}건 <span>{low} ~ {high}점</span></div>
    <div className="health-bars" role="group" aria-label="점수 추이에서 비교할 버전 선택">
      {points.map(entry => {
        const caption = [label(entry.id), entry.total + "점", entry.subject].join(" · ");
        return <button key={entry.id} aria-pressed={entry === selected} aria-label={caption} title={caption} onClick={() => choose(entry.id)}>
          <span style={{ height: (entry.total - low) * 100 / (high - low) + "%" }}/>
        </button>;
      })}
    </div>
    <div><code>{label(points[0].id)}</code><code>{label(points[points.length - 1].id)}</code></div>
  </div>;
}

function count(value: number, base?: number) {
  if (base === undefined) return <>{value} <small>비교 없음</small></>;
  const delta = value - base;
  return <>{value} <small>{delta === 0 ? "유지" : (delta > 0 ? "+" : "") + delta}</small></>;
}

function ChangeCost({ cost, base }: { cost: Entry["cost"]; base: Entry["cost"] }) {
  if (!cost) return <p>이 버전에는 대표 작업의 변경 범위 기록이 없습니다.</p>;
  const previous = new Map(base?.tasks.map(task => [task.name, task]));
  return <details className="health-cost" data-testid="health-cost">
    <summary>대표 작업 {cost.tasks.length}개 · 의존 관계 {count(cost.edges, base?.edges)}</summary>
    <div className="health-links">
      <span>실행 의존 {count(cost.runtime, base?.runtime)}</span>
      <span>영역 간 의존 {count(cost.cross, base?.cross)}</span>
      <span>영역 간 실행 의존 {count(cost.crossRuntime, base?.crossRuntime)}</span>
    </div>
    <p>각 수치 옆에 기준 버전 대비 증감을 표시합니다. 작업별로 미리 정한 TypeScript 파일과 폴더 기준 영역, 그 파일들이 직접 참조하는 작업 밖의 파일을 셉니다. 외부 참조에는 타입도 포함하며 같은 파일은 한 번만 셉니다. 심볼은 기준 파일의 최상위 선언이 참조하는 외부 함수·클래스·변수 수입니다. 연결은 선언과 대상의 쌍이며 타입, 동적 호출, 이름을 해석하지 못한 대상은 제외합니다.</p>
    <div className="health-cost-scroll">
      <table aria-label="대표 작업별 변경 범위">
        <thead><tr><th scope="col">대표 작업</th><th scope="col">기준 파일</th><th scope="col">폴더 영역</th><th scope="col">외부 참조</th><th scope="col">심볼</th><th scope="col">연결</th></tr></thead>
        <tbody>{cost.tasks.map(task => {
          const prior = previous.get(task.name);
          const valid = prior?.missing.length === 0 ? prior : undefined;
          return <tr key={task.name} data-testid="health-task">
            <th scope="row">{task.name}</th>
            {task.missing.length ? <td colSpan={5}>측정 불가 · 기준 파일 누락 {task.missing.join(", ")}</td> : <>
              <td>{count(task.files,     valid?.files)}</td>
              <td>{count(task.areas,     valid?.areas)}</td>
              <td>{count(task.neighbors, valid?.neighbors)}</td>
              <td>{task.symbols === undefined ? "—" : count(task.symbols, valid?.symbols)}</td>
              <td>{task.references === undefined ? "—" : count(task.references, valid?.references)}</td>
            </>}
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p>영역 간 의존은 이전 경로도 현재 기능에 맞춰 비교합니다. 작업별 폴더 영역은 당시 배치를 따르며 채팅 상단과 패널 배치에는 관련 CSS의 소유 영역도 포함합니다. 이 표는 구조상 확인할 범위를 보여 줍니다. 실제 수정 파일 수와 작업 시간은 별도로 측정해야 합니다.</p>
  </details>;
}

function Scorecard({ entries }: { entries: readonly Entry[] }) {
  const [selection, choose] = useState("");
  const entry = entries.find(item => item.id === selection) ?? entries[0];
  const parent = entries.find(item => item.id === entry.parent);
  const previous = new Map(parent?.metrics.map(metric => [metric.name, metric]));

  return <>
    <section className="health-overview" aria-label="선택 버전과 점수 추이">
      <div className="health-score">
        <select data-testid="health-commit" aria-label="비교할 버전" value={entry.id} onChange={event => choose(event.target.value)}>
          {entries.map(item => <option key={item.id} value={item.id}>{label(item.id)} · {item.subject}</option>)}
        </select>
        <div aria-live="polite"><strong>{entry.total.toFixed(2)}</strong> / 100 <Delta score={entry.total} base={parent?.total}/></div>
        <span title={entry.id}>{entry.date.slice(0, 10)} · {parent ? "기준 " + label(parent.id) : entry.parent ? "부모 커밋 기록 없음" : "최초 기록"}</span>
      </div>
      <Trend entries={entries} selected={entry} choose={choose}/>
    </section>
    <details className="health-files" key={entry.id}>
      <summary>{entry.subject} · 변경 파일 {entry.changed.length}개</summary>
      {entry.changed.map(file => <code key={file}>{file}</code>)}
    </details>
    <ChangeCost cost={entry.cost} base={parent?.cost}/>
    <div className="health-row health-labels"><span>평가 항목</span><span>측정값</span><span>점수 / 배점</span><span>기준 대비</span></div>
    {entry.metrics.map(metric => {
      const prior = previous.get(metric.name);
      return <details data-testid="health-metric" className="health-metric" key={metric.name}>
        <summary className="health-row">
          <strong>{metric.name}</strong>
          <span className="health-measure">{metric.measure}</span>
          <span>{metric.score.toFixed(2)} / {metric.max}</span>
          <Delta score={metric.score} base={prior?.score}/>
        </summary>
        <div className="health-evidence">
          {prior && <p>기준 {prior.score.toFixed(2)}점 · {prior.measure}</p>}
          <p>{metric.detail}</p>
          {prior && prior.files.length > 0 && <div>기준 버전의 근거{prior.files.map(file => <code key={file}>{file}</code>)}</div>}
          {metric.files.length > 0 && <div>측정 근거{metric.files.map(file => <code key={file}>{file}</code>)}</div>}
        </div>
      </details>;
    })}
  </>;
}

export function HealthView({ history, loading, error, refresh }: Props) {
  return <main className="health-view" data-testid="health-view" aria-busy={loading}>
    <div className="health-content">
      <header>
        <h1>아키텍처 건전성</h1>
        <button data-testid="health-refresh" disabled={loading} onClick={refresh}>{loading ? "불러오는 중…" : "새로고침"}</button>
      </header>
      <p>{history?.version === "v3" ? "Git 변경 · 테스트 실행 이력 · 정적 분석" : "정적 분석"} {history?.version} · 각 커밋은 첫 번째 부모와, 작업본은 기준 커밋과 비교합니다. 점수는 구조에 대한 추정치입니다. 새로고침은 개발 앱에서 작업본을 재측정하며 배포 앱에서는 빌드 기록을 읽습니다.</p>
      {history?.version === "v3" && <p>변경 비용은 최근 제품 변경 커밋 30건을 기준으로 합니다. 안정성은 작업 원장에 남은 테스트 명령 최대 200회의 종료 결과를 반영합니다. 미커밋 코드는 정적 분석에 포함합니다. 이전 산식의 점수와 직접 비교하지 마세요.</p>}
      {error && <p role="alert">건전성 기록을 갱신하지 못했습니다. {error}</p>}
      {history?.warning && <p role="status">{history.warning}</p>}
      {history?.entries.length ? <Scorecard entries={history.entries}/>
        : !loading && !error && <p role="status">표시할 건전성 기록이 없습니다.</p>}
    </div>
  </main>;
}
