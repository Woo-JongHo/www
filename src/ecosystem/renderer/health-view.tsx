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
          {prior && prior.files.length > 0 && <div>기준 버전의 관련 파일{prior.files.map(file => <code key={file}>{file}</code>)}</div>}
          {metric.files.length > 0 && <div>관련 파일{metric.files.map(file => <code key={file}>{file}</code>)}</div>}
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
      <p>정적 분석 {history?.version} · 각 커밋은 첫 번째 부모와, 작업본은 기준 커밋과 비교합니다. 점수는 구조에 대한 추정치입니다. 새로고침은 개발 앱에서 작업본을 재측정하며 배포 앱에서는 빌드 기록을 읽습니다.</p>
      {error && <p role="alert">건전성 기록을 갱신하지 못했습니다. {error}</p>}
      {history?.warning && <p role="status">{history.warning}</p>}
      {history?.entries.length ? <Scorecard entries={history.entries}/>
        : !loading && !error && <p role="status">표시할 건전성 기록이 없습니다.</p>}
    </div>
  </main>;
}
