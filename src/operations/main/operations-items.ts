/**
 * @architecture arch.native.projects
 * @implements RESP-NATIVE-PROJECTS
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { parseGitHubIssueConfig, type GitHubIssueLink } from "../../dashboard/main/dashboard-github.mts";
import type { DashboardProject, DashboardProjectSnapshot, DashboardSnapshot, DashboardWork } from "../../contracts/model/dashboard";
import type { ItemSource, TodoItem } from "../../contracts/model/operations";

export type { TodoItem, ItemSource } from "../../contracts/model/operations";

type Issue = { number: number; title: string; updatedAt: string };
const execute = promisify(execFile);
const processOptions = { windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 };
const repoPattern = /^[a-z\d-]+\/[a-z\d_.-]+$/i;

// 현재 장치의 작업 상세 경로는 프로젝트 목록을 읽을 때만 연결한다.
const localKeys = new WeakMap<DatabaseSync, Map<string, string>>();

export function initItems(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ops_work(project TEXT NOT NULL, work TEXT NOT NULL, title TEXT NOT NULL,
      reason TEXT NOT NULL, at TEXT NOT NULL, attention INTEGER NOT NULL, PRIMARY KEY(project,work));
    CREATE TABLE IF NOT EXISTS ops_issues(project TEXT NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL,
      at TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY(project,number));
    CREATE TABLE IF NOT EXISTS ops_links(project TEXT NOT NULL, number INTEGER NOT NULL, work TEXT NOT NULL,
      url TEXT NOT NULL, PRIMARY KEY(project,number), UNIQUE(project,work));
    CREATE TABLE IF NOT EXISTS ops_sources(project TEXT NOT NULL, name TEXT NOT NULL, source TEXT NOT NULL,
      checked TEXT NOT NULL, error TEXT, PRIMARY KEY(project,source));
    CREATE TABLE IF NOT EXISTS ops_pins(id TEXT PRIMARY KEY, at TEXT NOT NULL);
    CREATE VIEW IF NOT EXISTS dashboard_todos AS
    WITH rows(id,projectId,projectName,kind,sourceId,title,reason,at,attention,workId,url) AS (
      SELECT 'work:'||w.project||':'||w.work,w.project,s.name,'work',w.work,w.title,w.reason,
        max(w.at,coalesce(i.at,w.at)),w.attention,w.work,l.url
        FROM ops_work w JOIN ops_sources s ON s.project=w.project AND s.source='work'
        LEFT JOIN ops_links l ON l.project=w.project AND l.work=w.work
        LEFT JOIN ops_issues i ON i.project=l.project AND i.number=l.number
      UNION ALL
      SELECT CASE WHEN l.work IS NULL THEN 'github:'||i.project||':'||i.number ELSE 'work:'||i.project||':'||l.work END,
        i.project,s.name,'github',CAST(i.number AS TEXT),i.title,'열린 GitHub 이슈',i.at,0,NULL,i.url
        FROM ops_issues i JOIN ops_sources s ON s.project=i.project AND s.source='github'
        LEFT JOIN ops_links l ON l.project=i.project AND l.number=i.number
        LEFT JOIN ops_work w ON w.project=l.project AND w.work=l.work WHERE w.work IS NULL
      UNION ALL
      SELECT 'fta:'||id,'fta-origin','FTA원산지','fta',id,title,reason,at,1,NULL,NULL FROM fta_pending_actions
    )
    SELECT rows.*, p.at AS pinnedAt FROM rows LEFT JOIN ops_pins p USING(id);
  `);
}
export function listItems(db: DatabaseSync): TodoItem[] {
  const rows=db.prepare("SELECT * FROM dashboard_todos ORDER BY pinnedAt IS NULL,julianday(pinnedAt) DESC,attention DESC,julianday(at) DESC,id").all();
  return rows.map(row=>({
    id:String(row.id), projectId:String(row.projectId), projectName:String(row.projectName), sourceId:String(row.sourceId),
    title:String(row.title), reason:String(row.reason), at:String(row.at), attention:!!row.attention,
    pinned:row.pinnedAt!==null, kind:row.kind==="work" ? "work" : row.kind==="github" ? "github" : "fta",
    workId:row.workId===null?null:String(row.workId), url:row.url===null?null:String(row.url),
    localProjectKey:localKeys.get(db)?.get(String(row.id))??null,
  }));
}
export function pinItem(db: DatabaseSync, id: string, pinned: boolean) {
  if (!db.prepare("SELECT 1 FROM dashboard_todos WHERE id=?").get(id)) throw Error("현재 할 일을 찾을 수 없습니다.");
  if (pinned) db.prepare("INSERT INTO ops_pins VALUES (?,?) ON CONFLICT(id) DO NOTHING").run(id,new Date().toISOString());
  else db.prepare("DELETE FROM ops_pins WHERE id=?").run(id);
}
export function listItemSources(db: DatabaseSync): ItemSource[] {
  return db.prepare("SELECT * FROM ops_sources ORDER BY name,source").all().map(row=>({
    projectId:String(row.project),projectName:String(row.name),source:row.source==="github"?"github":"work",
    checkedAt:String(row.checked),error:row.error===null?null:String(row.error),
  }));
}
async function repository(project: DashboardProject): Promise<string | null> {
  const {stdout}=await execute("git",["-C",project.path,"remote","get-url","origin"],processOptions);
  const match=/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-z\d-]+\/[a-z\d_.-]+)\/?$/i.exec(stdout.trim());
  return match?.[1].replace(/\.git$/i,"")??null;
}
async function openIssues(repo: string): Promise<Issue[]> {
  if(!repoPattern.test(repo)) throw Error("GitHub 저장소 이름 오류");
  const {stdout}=await execute("gh",["api","--hostname","github.com","--paginate",
    `repos/${repo}/issues?state=open&per_page=100`,"--jq",
    ".[] | select(has(\"pull_request\") | not) | {number,title,updatedAt:.updated_at} | @json"],processOptions);
  const value: unknown=stdout.trim() ? stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line)) : [];
  if(!Array.isArray(value) || !value.every((i:unknown)=>i!==null && typeof i==="object" &&
    "number" in i && Number.isSafeInteger(i.number) && Number(i.number)>0 && "title" in i && typeof i.title==="string" &&
    "updatedAt" in i && typeof i.updatedAt==="string" && Number.isFinite(Date.parse(i.updatedAt)))) throw Error("GitHub 이슈 응답 오류");
  return value;
}
async function links(project: DashboardProject, repo: string): Promise<GitHubIssueLink[]> {
  const file=join(project.path,"docs","github-issues.json");
  try {
    const info=await lstat(file);
    if(!info.isFile() || info.size>256*1024) throw Error("이슈 연결 파일 오류");
    const config=parseGitHubIssueConfig(JSON.parse(await readFile(file,"utf8")));
    if(config.repository.toLowerCase()!==repo.toLowerCase()) throw Error("연결 저장소 불일치");
    return config.links;
  } catch(error) {
    if(error instanceof Error && "code" in error && error.code==="ENOENT") return [];
    throw error;
  }
}
function itemText(value:string) {
  // 경로가 섞인 자유 입력은 운영 스냅샷으로 내보내지 않는다.
  return /(?:\b[a-z]:[\\/]|\\\\|(?:^|[\s"'(=:])\/(?!\/)[^\s/]+)/i.test(value) ? "원본에서 확인" : value;
}
const workReasons: Record<DashboardWork["status"],string> = {
  ready:"시작할 작업", draft:"계획 정리", in_progress:"진행 중", verifying:"검토 필요", done:"완료", cancelled:"취소",
};

export async function collectItems(db: DatabaseSync,snapshot: DashboardSnapshot,
  readers={repository,openIssues,links}) {
  const keys=localKeys.get(db)??new Map<string,string>();
  localKeys.set(db,keys);
  const groups=new Map<string,DashboardProjectSnapshot[]>();
  for(const item of snapshot.projects){
    const key=item.canonicalKey??item.project.key;
    const group=groups.get(key)??[];
    group.push(item);groups.set(key,group);
  }
  async function collectGithub(project: DashboardProject, repo: string | null) {
    let issues: Issue[]|null=null, connected: GitHubIssueLink[]|null=null;
    let githubError: string|null=null;
    if(repo){
      try {issues=await readers.openIssues(repo);} catch {githubError="GitHub 이슈 수집 실패";}
      try {connected=await readers.links(project,repo);} catch {githubError="이슈 연결 확인 실패";}
    } else githubError="GitHub 저장소 연결 미확인";
    return { issues, connected, githubError };
  }

  const updateSource=db.prepare(`INSERT INTO ops_sources VALUES(?,?,?,?,?) ON CONFLICT(project,source)
    DO UPDATE SET name=excluded.name,checked=excluded.checked,error=excluded.error`);
  // 같은 저장소의 체크아웃들을 먼저 모아 한 번만 교체한다.
  const sources=new Map<string,{repo:string|null;project:DashboardProject;group:DashboardProjectSnapshot[]}>();
  for (const [key, group] of groups) await identifySource(key, group);

  async function identifySource(key: string, group: DashboardProjectSnapshot[]) {
    const project=(group.find(p=>p.project.key===key)??group[0]).project;
    let repo: string|null=null;
    try {repo=await readers.repository(project);} catch { /* 이전에 확인한 저장소를 유지한다. */ }
    if(!repo && project.kind==="www") repo=snapshot.githubIssues?.repository??null;
    if(repo && !repoPattern.test(repo)) repo=null;
    const lower=repo?.toLowerCase();
    const named=[...groups.values()].filter(g=>g[0].project.name===project.name);
    const previous=db.prepare("SELECT DISTINCT project FROM ops_sources WHERE name=?").all(project.name);
    const remembered = previousSource();
    function previousSource() {
      const oldProjects=new Set<string>();
      if(!repo) {
        const owner=db.prepare("SELECT project FROM ops_work WHERE work=?");
        for(const {cards} of group) for(const card of cards){
          for(const row of owner.all(card.id.toLowerCase())) oldProjects.add(String(row.project));
        }
      }
      return oldProjects.size===1 ? [...oldProjects][0] :
        named.length===1 && previous.length===1 ? String(previous[0].project) : null;
    }
    const firstWork=group.flatMap(entry=>entry.cards.map(card=>card.id.toLowerCase())).sort()[0];
    const localIdentity=named.length===1?project.name.normalize("NFC"):firstWork??key;
    const sourceId=project.kind==="www"?"www":lower==="woo-world/gmbkorea-fta"?"fta-origin":
      lower?`github:${lower}`:remembered??`local:${createHash("sha256").update(localIdentity).digest("hex")}`;
    const current=sources.get(sourceId);
    if(current) current.group.push(...group);
    else sources.set(sourceId,{repo,project,group:[...group]});
  }

  for(const [sourceId,{repo,project,group}] of sources){
    const workError=group.some(p=>p.coverage==="failed"||p.coverage==="partial")?"작업 기록 일부 수집 실패":null;
    const candidates=group.flatMap(p=>p.cards.map(card=>({card,project:p.project})));
    const byWork=new Map(candidates.reverse().map(item=>[item.card.id.toLowerCase(),item]));
    const cards=[...byWork.values()];
    const dated=await Promise.all(cards.map(async ({card,project:p})=>{
      let at: string|null=null;
      try {at=(await stat(join(p.path,card.sourcePath))).mtime.toISOString();} catch { /* 변경을 관측한 시각을 사용한다. */ }
      return {card,at};
    }));
    const { issues, connected, githubError } = await collectGithub(project, repo);
    db.exec("BEGIN IMMEDIATE");
    try{
      updateSource.run(sourceId,itemText(project.name),"work",snapshot.capturedAt,workError);
      updateSource.run(sourceId,itemText(project.name),"github",snapshot.capturedAt,githubError);
      const seen=new Set<string>();
      for(const {card,at} of dated){
        const work=card.id.toLowerCase();
        if(card.status==="done"||card.status==="cancelled"){
          db.prepare("DELETE FROM ops_work WHERE project=? AND work=?").run(sourceId,work);
          continue;
        }
        seen.add(work);
        const title=itemText(card.title);
        const reason=itemText(card.blockedReason || workReasons[card.status]);
        const attention=Number(!!card.blockedReason || card.status==="verifying");
        db.prepare(`INSERT INTO ops_work VALUES(?,?,?,?,?,?) ON CONFLICT(project,work) DO UPDATE SET
          at=CASE WHEN ? IS NULL AND title=excluded.title AND reason=excluded.reason AND attention=excluded.attention
          THEN at ELSE excluded.at END,title=excluded.title,reason=excluded.reason,attention=excluded.attention`)
          .run(sourceId,work,title,reason,at??snapshot.capturedAt,attention,at);
        keys.set(`work:${sourceId}:${work}`,card.projectKey);
      }
      if(!workError){
        for(const row of db.prepare("SELECT work FROM ops_work WHERE project=?").all(sourceId)){
          if(!seen.has(String(row.work))) db.prepare("DELETE FROM ops_work WHERE project=? AND work=?").run(sourceId,row.work);
        }
      }
      if(issues){
        db.prepare("DELETE FROM ops_issues WHERE project=?").run(sourceId);
        const insert=db.prepare("INSERT INTO ops_issues VALUES(?,?,?,?,?)");
        for(const issue of issues) insert.run(sourceId,issue.number,itemText(issue.title),new Date(issue.updatedAt).toISOString(),`https://github.com/${repo}/issues/${issue.number}`);
      }
      if(connected){
        db.prepare("DELETE FROM ops_links WHERE project=?").run(sourceId);
        const insert=db.prepare("INSERT INTO ops_links VALUES(?,?,?,?)");
        for(const link of connected) insert.run(sourceId,link.number,link.workId.toLowerCase(),`https://github.com/${repo}/issues/${link.number}`);
      }
      db.exec("COMMIT");
    } catch(error){db.exec("ROLLBACK");throw error;}
  }
}
