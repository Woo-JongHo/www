const nonWritingDenials = /(?:원인\s*)?(?:(?:탐색|조사|분석|검색|찾기|검토|확인|점검)(?:은|는|을|를)?\s*(?:하)?지(?:는)?|찾아(?:보)?지|찾지)\s*(?:말(?:고|아(?:줘|요)?|라)|마|않(?:고|도록|게|아야))|\b(?:do\s+not|don['’]t|never|without)\s+(?:first\s+)?(?:explor(?:e|ing)|investigat(?:e|ing))\b/gi;

export function modeFor(request: string, explicit?: string): "QUICK" | "EXPLORE" | "VERIFY" {
  if (/분석만|설계만|생각만/.test(request) && explicit?.toUpperCase() !== "VERIFY") throw new Error("분석 전용 THINK는 아직 지원하지 않습니다. 쓰기 모드로 확대하지 않습니다.");
  if (explicit) {
    const mode = explicit.toUpperCase();
    if (mode === "QUICK" || mode === "EXPLORE" || mode === "VERIFY") return mode;
    throw new Error("지원 모드는 quick, explore, verify입니다.");
  }
  const research = /찾아|놓친|(?:원인\s*(?:규명|파악|분석|조사)|탐색|조사|분석)\s*(?:하(?:고|기|자|라|도록)|해|을|를|부터|후)|(?:^|\s)(?:explore|investigate)\b/i;
  const openImprovement = /(?:개선|개량|최적화)(?:해|하(?:자|라|도록))/;
  const requestsResearch = request.split(/[.!?;\n]+/).some(clause => {
    const intent = clause.replace(nonWritingDenials, " ");
    return research.test(intent) || (intent === clause && openImprovement.test(intent));
  });
  if (requestsResearch) return "EXPLORE";
  if (/검증|확인|점검|검토|리뷰|읽어|살펴|verify|audit|review/i.test(request) && !hasWriteIntent(request)) return "VERIFY";
  return "QUICK";
}

const koreanFileAction = /수정|변경|편집|고치|바꾸|건드리|건들|손(?:을|도)?\s*대|손보|만지|삭제|작성|저장|기록|생성|추가|쓰기?|적|지우|만들|업데이트|갱신|교체|이동|이름\s*변경/;
const koreanEmphasis = /(?:(?:절대로?|아예|일절|전혀|엄격히|명시적으로)\s*)?/.source;
const koreanConditionalRestriction = String.raw`(?:하)?면\s*${koreanEmphasis}안`;
const koreanInability = String.raw`수(?:는|도|가)?\s*${koreanEmphasis}없`;
const koreanAbilityRestriction = String.raw`할\s*(?:${koreanInability}|(?:권한|허가|승인)(?:이|은|도)?\s*${koreanEmphasis}없)`;
const koreanConjugatedFileRestriction = String.raw`(?:건드릴|건들|고칠|바꿀|쓸|적을|지울|만들|손(?:을|도)?\s*댈|만질|손볼)\s*${koreanInability}`;
const koreanDirectRestriction = String.raw`안\s*(?:해|하|돼|되)`;
const koreanNominalRestriction = String.raw`(?:은|는|을|를|도)?\s*${koreanEmphasis}(?:없이|금(?:지|합니다|한다|함)|불가|불허|못\s*(?:합니다|한다|함|해)|(?:가)?하지\s*(?:말|마|않)|가하면\s*${koreanEmphasis}안|(?:허용|허락|승인)(?:하지\s*(?:않|못)|되지\s*않|할\s*수\s*없))`;
const koreanActRestriction = String.raw`(?:하는|한|는|기)\s*(?:행위|작업|동작|것)${koreanNominalRestriction}`;
const koreanAfterRestriction = String.raw`(?:수정해|변경해|편집해|고쳐|바꿔|건드려|건들어|손(?:을|도)?\s*대|손봐|만져|삭제해|작성해|저장해|기록해|써|적어|만들어|지워)(?:서(?:는)?|선)\s*${koreanEmphasis}안`;
const koreanPassiveRestriction = String.raw`(?:되지(?:는)?\s*(?:않|말|마)|되면\s*${koreanEmphasis}안|(?:되어|돼)서(?:는)?\s*${koreanEmphasis}안)`;
const koreanRequiredAbsence = String.raw`(?:없어야|없도록|없게)`;
const preserveOriginalAbsence = new RegExp(
  String.raw`원본(?:\s*(?:파일|코드))?(?:에는|에만|은|는|에)?\s*(?:변경|수정|편집|쓰기|저장|기록)(?:이|가|은|는|도)?\s*${koreanEmphasis}${koreanRequiredAbsence}`,
  "g",
);
const preserveOriginalPassive = new RegExp(String.raw`원본(?:\s*(?:파일|코드))?(?:은|는|이|가)?\s*(?:${koreanFileAction.source})${koreanPassiveRestriction}`, "g");
const koreanFileProhibition = String.raw`(?:파일|코드|소스(?:\s*코드)?)(?:은|는|이|가|을|를|도|에는|에)?\s*${koreanEmphasis}[가-힣]{2,}(?:하지\s*(?:말|마|않)|지(?:는)?\s*않(?:도록|게|아야)|해서(?:는)?\s*${koreanEmphasis}안|${koreanConditionalRestriction}|${koreanAbilityRestriction})`;
const originalOnlyRestriction = new RegExp(
  String.raw`원본(?:에는|에만|은|을|의|에)?\s*(?:${koreanFileProhibition}|(?:파일(?:에는|은|을|에)?\s*)?${koreanEmphasis}(?:(?:${koreanFileAction.source})(?:하지는|하지|지\s*(?:말|마)|${koreanConditionalRestriction}|${koreanAbilityRestriction}|${koreanNominalRestriction}|${koreanActRestriction}|(?:하)?기${koreanNominalRestriction}|(?:은|는|을|를|도)?\s*${koreanEmphasis}${koreanDirectRestriction})|${koreanAfterRestriction}|${koreanConjugatedFileRestriction}))`,
  "g",
);
const koreanWriteRestriction = new RegExp([
  String.raw`(?:${koreanFileAction.source})(?:은|는|을|를|도)?\s*${koreanEmphasis}(?:하지|(?:하)?지\s*(?:말|마|않)|${koreanConditionalRestriction}|${koreanAbilityRestriction}|${koreanDirectRestriction})`,
  koreanAfterRestriction,
  koreanConjugatedFileRestriction,
  String.raw`(?:${koreanFileAction.source})${koreanPassiveRestriction}`,
  koreanFileProhibition,
  String.raw`(?:${koreanFileAction.source})${koreanActRestriction}`,
  String.raw`(?:변경|수정|편집|쓰기|저장|기록|생성|추가|삭제|작성|업데이트|갱신|교체|이동)${koreanNominalRestriction}`,
  /(?:검토|점검|분석|조사|확인|읽기)만/.source,
].join("|"));

function hasWriteIntent(request: string): boolean {
  const scope = request.replace(originalOnlyRestriction, "원본 보호").replace(preserveOriginalPassive, "원본 보호").replace(preserveOriginalAbsence, "원본 보호").replace(nonWritingDenials, " ");
  const negativeClauses = scope.match(/\b(?:do\s+not|don['’]t|never|(?:must|should|may|can|shall)\s+not|cannot|can['’]t|no|without)\b[^.!?;\n]*/gi) ?? [];
  const passiveProhibitions = scope.match(/[^.!?;\n]*\b(?:is|are|be)\s+(?:strictly\s+)?(?:prohibited|forbidden|disallowed|not\s+(?:allowed|permitted|authorized))\b/gi) ?? [];
  const writeWords = /\b(?:creat(?:e|ed|ing)|writ(?:e|es|ten|ing)|sav(?:e|ed|ing)|modif(?:y|ied|ying|ications?)|mutat(?:e|es|ed|ing|ions?)|chang(?:e[sd]?|ing)|edit(?:s|ed|ing)?|touch(?:ing|es|ed)?|updat(?:e[sd]?|ing)|add(?:ed|ing)?|remov(?:e|ed|ing)|delet(?:e|ed|ing)|fix(?:ed|ing)?|appl(?:y|ies|ied|ying)|patch(?:es|ed|ing)?|alter(?:ed|ations?)?|replac(?:e|ed|ing)|(?:over|re)writ(?:e|es|ten|ing)|renam(?:e|ed|ing))\b/i;
  const mentionsWriteScope = /파일|코드|소스|작업\s*트리|패치|쓰기|변경|수정|편집|저장|기록|\b(?:file|files|code|source|worktree|patch|write|writes|changes|edits|modifications)\b/i;
  const preserveEnglishScope = /\b(?:keep(?:ing)?|leav(?:e|ing)|preserv(?:e|ing))\b[^.!?;\n]{0,80}\b(?:unchanged|untouched|intact|as[- ]is)\b/i;
  const unchangedEnglishFiles = /\b(?:files?|(?:source\s+)?code|worktree)\s+(?:(?:must|shall|should)\s+)?(?:remain|stay|be(?:\s+(?:kept|left|preserved))?)\s+(?:unchanged|unmodified|unedited|untouched|intact|as[- ]is)\b/i;
  const preserveKoreanScope = /(?:(?:^|[.!?;,\n])\s*|(?:모든|전체|기존)\s+)(?:파일|코드|소스(?:\s*코드)?)(?:의)?(?:\s*(?:내용|상태|구성|구조|형식|설정))?(?:은|는|을|를|도)?\s*(?:전부\s*)?그대로/;
  const fileProhibition = new RegExp(String.raw`(?:파일|코드|소스|작업\s*트리|패치|변경|수정|편집|쓰기|저장|기록)[^.!?;,\n]{0,64}(?:금(?:지|합니다|한다|함)|불가|불허|삼가|자제|(?:허락|허용)하지\s*않|못\s*(?:합니다|한다|해|하도록|하게|함)|(?:하)?지(?:는)?\s*(?:말|마|않|못)|${koreanRequiredAbsence})`);
  if (koreanWriteRestriction.test(scope) || fileProhibition.test(scope) || preserveKoreanScope.test(scope) || /읽기\s*전용|\bread[ -]?only\b/i.test(scope)
    || [...negativeClauses, ...passiveProhibitions].some(clause => writeWords.test(clause) || mentionsWriteScope.test(clause))
    || preserveEnglishScope.test(scope) || unchangedEnglishFiles.test(scope)) return false;
  const asksPermission = /도\s*(?:될(?:지|까)|되(?:는지|나요|냐|나|겠)|돼(?:요|나요|죠|나)|괜찮(?:을|은|나)|좋을)|\b(?:may|should|can|could)\s+i\s+(?:edit|write|change|modify|apply|fix)\b|\bis\s+it\s+(?:okay|permitted|allowed)\s+to\b/i;
  if (asksPermission.test(scope) || (/(?:할\s*수\s*있는지|가능한지|방법|여부)/.test(request) && !/(?:해줘|해라|해주|하라|진행해)/.test(request))) return false;
  const koreanWriteIntent = /(?:(?:수정|변경|편집|이동|추가|삭제|제거|구현|개선|생성|작성|적용|정렬|리팩터링)(?:해|하(?:라|세요|자|도록))|고쳐|바꿔|옮겨|만들어)(?:\s*(?:줘|주(?:세요|십시오)|라))?\s*$/;
  const englishWriteIntent = /(?:^|[.!?;\n]\s*)(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:fix|implement|modify|change|add|remove|edit|update)\b|\b(?:and|then)\s+(?:fix|implement|modify|change|add|remove|edit|update)\b/i;
  const permitsWrite = (clause: string) => koreanWriteIntent.test(clause.trim()) || englishWriteIntent.test(clause.trim());
  const clauses = scope.split(/[.!?;,\n]+|\bbut\b/i);
  if (clauses.some(clause => mentionsWriteScope.test(clause) && !permitsWrite(clause))) return false;
  return clauses.some(permitsWrite);
}

/** 격리 사본에 쓰려면 명시 승인이 필요하며 읽기 요청과 VERIFY는 읽기 전용이다. */
export function writeScopeFor(request: string, mode: "QUICK" | "EXPLORE" | "VERIFY", allowWrite = false): "read-only" | "isolated-copy" {
  return allowWrite === true && mode !== "VERIFY" && hasWriteIntent(request) ? "isolated-copy" : "read-only";
}
