/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { MapLog, MapLogExample } from "./shared";

type Sample = {template:string; args:readonly string[]; source:MapLogExample["source"]; kind:MapLog["kind"]};
// 2026-12-01 2026-2902 실행에서 확인한 값과 별도 재현 상황의 값은 섞지 않는다.
// args는 Python 로거의 포맷이 적용된 문자열이다 (%r의 따옴표와 소수점 자리 포함).
const observed=(template:string,kind:MapLog["kind"],...args:string[]):Sample=>({template,kind,args,source:"observed"});
const scenario=(template:string,kind:MapLog["kind"],...args:string[]):Sample=>({template,kind,args,source:"illustrative"});
const key="2026-2902";
const archiveFailure=observed("[입력자료] TEMP 이동 실패 — %s: %s","failure",key,
  "인보이스 이동 실패: PermissionError: [WinError 32] 다른 프로세스가 파일을 사용 중이기 때문에 프로세스가 액세스 할 수 없습니다: '[경로 생략]/2026-2902.xlsx'");
const overview=(field:string,value:string)=>observed("[신청개요] %s 완료 — value=%s (확인됨)","success",field,value);
const save=(section:string)=>observed("["+section+"] 임시저장 완료 — %s","success",key);
const warn=(section:string,field:string)=>scenario("["+section+"] %s 실패 — %s","failure",field,"TimeoutException: 확인창을 기다리는 시간이 초과되었습니다");

const samples:Record<string,Sample[]> = {
  "t1.u1.setup":[observed("setting 완료 — 입력 %d개 경로 resolve + 결과 경로 확인","success","5"),
    scenario("설정에 %s 경로가 없습니다 (config.txt 확인)","warning","Input_Invoice")],
  "t1.u2.require":[observed("require 완료 — 필수 입력 %d종 확인, BL 폴더 %s (자료 유무는 worklist가 판정)","success","3","있음"),
    scenario("BL 폴더 없음 — 전 건 Case2로 진행합니다: %s","warning","03_BL")],
  "t1.u3.worklist":[observed("worklist 완료 — 처리 %d건 (Case1 %d / Case2 %d), 제외 %d건, 경고 %d건","summary","1","0","1","0","0"),
    scenario("[SETTING-002] %s %s 결측 — 제외 (둘 다 필수)","warning",key,"인보이스")],
  "t2.u1.co":[observed("co 완료 — 면장 파싱 %d건 성공, %d건 제외, 총 소요=%.2f초","summary","1","0","1.17"),
    scenario("[%s] 면장 파싱 실패 — 제외 (%s): %s","failure",key,"ValueError","신고번호를 찾지 못했습니다")],
  "t3.u1.invoice":[observed("invoice 완료 — 인보이스 추출 %d건 성공, %d건 제외","summary","1","0"),
    scenario("[%s] 국가 미판정 — INDIA/CHINA 표기를 찾지 못했습니다","warning",key)],
  "t3.u2.codemap":[observed("[코드맵] %s — 코드 %d개 · 기초자료 없음 %d · 보정 확인필요 %d · 첨부 없음 %d","summary",key,"6","0","2","5"),
    scenario("[코드맵] %s — INVOICE 시트를 찾지 못했다","warning",key)],
  "t4.u1.bl":[observed("bl 완료 — BL 파싱 %d건 성공, %d건 제외, %d건 BL 없음(Case2 정상)","summary","0","0","1"),
    scenario("[%s] BL 파싱 실패 — 제외 (%s): %s","failure",key,"ValueError","선적일자를 읽을 수 없습니다")],
  "t5.u1.open":[observed("디버깅 포트 %d 열림 — 드라이버 연결 준비 완료","success","9222")],
  "t5.u2.login":[observed("로그인 버튼 클릭","progress"),
    scenario("로그인 버튼 클릭 실패. %s: %s","failure","TimeoutException","로그인 버튼을 찾지 못했습니다")],
  "t5.u3.cert":[observed("인증서 선택 클릭","progress"),
    scenario("인증서 확인 후 알럿 — 인증 실패: %r","failure","'인증서 비밀번호를 확인하세요.'")],
  "t5.u4.fta":[observed("'FTA원산지' 메뉴 클릭","progress"),
    scenario("FTA원산지 화면이 아니다 — title=%r","failure","'로그인'")],
  "t6.u1.seqno":[observed("[신청개요] 채번 완료 — 신고 건 %s 신청번호=%s","success",key,"53123-26-******X"),
    scenario("[신청개요] 채번 클릭은 됐으나 신청번호를 읽지 못했습니다 — 화면 증적 확인","warning")],
  "t6.u2.customs":[overview("신청세관","030"),warn("신청개요","신청세관")],
  "t6.u3.applicant":[overview("신청인 구분","02"),warn("신청개요","신청인 구분")],
  "t6.u4.agreement":[overview("FTA 협정(중국)","112"),warn("신청개요","FTA 협정(중국)")],
  "t6.u5.save":[save("신청개요"),warn("신청개요","임시저장")],
  "t7.u1.tab":[observed("[공통사항] 탭 진입 완료 (확인됨)","success")],
  "t7.u2.exporter":[observed("[공통사항] 수출자 완료 — %r","success","'GMB KOREA CORP.'"),warn("공통사항","수출자")],
  "t7.u3.manufacturer":[observed("[공통사항] 생산자 완료 — 수출자와 동일 (확인됨)","success"),warn("공통사항","생산자")],
  "t7.u4.importer":[observed("[공통사항] 수입자 완료 — %r","success","'QINGDAO GMB AUTOMOTIVE CO LTD'"),warn("공통사항","수입자")],
  "t7.u5.cert_no":[observed("[공통사항] 인증수출업체 유효성 통과 — %r","success","'유효성 검증이 완료 되었습니다.'"),warn("공통사항","인증수출업체내역확인")],
  "t7.u6.export_decl":[observed("[공통사항] 수출증빙 조회 완료 — 수리일자=%r","success","'2026-11-26'"),warn("공통사항","수출증빙")],
  "t7.u7.transport":[observed("[공통사항] 운송정보 — BL 없음(Case2), 선적·출항일자·선박명·목적항을 비운다","progress"),warn("공통사항","운송정보")],
  "t7.u8.invoice_no":[observed("[공통사항] %s 기입 — %r (확인됨)","success","송품장번호","'2026-2902'"),warn("공통사항","송품장번호")],
  "t7.u9.signature":[observed("[공통사항] 서명이미지 완료 — 등록번호=%r","success","'6098102857002'"),warn("공통사항","서명이미지")],
  "t7.u10.attachment":[observed("[공통사항] 첨부서류 %d/%d건 — %s","summary","2","2","2026-2902.xlsx, WB151000000900.pdf"),warn("공통사항","첨부서류")],
  "t7.u11.save":[save("공통사항"),warn("공통사항","임시저장")],
  "t8.u1.codes":[observed("[물품내역] 금액 합산 — 코드=%d개 개별합=%s TOTAL=%s(금액열=%s 수량·단가열=%s) 비율합=%s","summary","6","610268.7999999999","610268.8","11","[7, 9]","100.00%")],
  "t8.u3.pdf":[observed("[첨부] %s.pdf 저장 — %s 행 %d에서 %s바이트","success","WB151000000900","xl/embeddings/oleObject2.bin","72","125,733"),
    observed("[첨부] 못 꺼낸 코드 %d개 — %s","warning","2","VS597000001900, WB160000200900")],
  "t8.u4.weight":[observed("[중량] 산출 — 파일=%s 시트=%r 코드=%s 품명=%r 매칭행=%s 중량=%s 출처=%s","success","2026-2902.xlsx","'P-1 '","WB160000200900","'J16083-16BR'","[30]","700","win32com 재계산"),
    scenario("[중량] Excel 강제 재계산 실패 — %s: %s","warning","PermissionError","통합 문서를 열 수 없습니다")],
  "t8.u6.tab":[observed("[물품내역] 탭 진입 완료 (확인됨)","success")],
  "t8.u7.load":[observed("[물품내역] 수출물품 목록 %d행 — 신고번호=%r","success","7","'2237*********X'")],
  "t8.u8.items":[observed("[물품내역] HS정정코드 기입 — %s → %s (첨부 있음)","success","WB151000000900","8483109090"),
    scenario("[물품내역] ! HS정정코드 없음 — %s (첨부 있음, H열 비어 있음)","warning","WB160000200900")],
  "t8.u9.save":[save("물품내역")],
  "t9.u1.notify":[scenario("[메일] 발송 완료 — %s (%s)","success","operator@example.org","FTA 원산지 처리결과 — 완료 1건"),
    scenario("[메일] 발송 실패 — %s:%s → %s: %s","failure","smtp.example.org","465","operator@example.org","연결 시간 초과")],
  "t10.u1.archive":[observed("[입력자료] TEMP 정리 완료 — 이동 %d건 · 중복 원본삭제 %d건 · 건너뜀 %d건 · 실패 %d건","summary","1","0","0","1"),archiveFailure]
};

// 공통 종료는 업무 결과와 별개다. 각 Unit에 실제 존재하는 현재 로거의 정의만 사용한다.
const observedElapsed:Record<string,string>={"p1.t8.u2.origin":"0.2초","p1.t8.u5.calc":"0.0초"};
const end="[Unit] %s 종료 — %s (%s)";
export function examplesForUnit(unitId:string,logs:MapLog[]):MapLogExample[] {
  const candidates=[...(samples[unitId.replace(/^p1\./,"")]??[])];
  const duration=observedElapsed[unitId];
  if(duration) candidates.unshift(observed(end,"runner",unitId,duration,"ok"));
  const result:MapLogExample[]=[];
  function include(sample:Sample){
    const log=logs.find(l=>l.text===sample.template && (sample.kind!=="runner" || l.kind==="runner"));
    if(!log)return;
    let index=0;
    const message=log.text.replace(/%(?:\.\d+)?[dsrf]/g,()=>sample.args[index++]??"");
    if(index!==sample.args.length)return;
    result.push({kind:sample.kind,level:log.level,message,source:sample.source,path:log.path,line:log.line});
  }
  candidates.forEach(include);
  if(!result.length)include(scenario(end,"runner",unitId,"0.3초","ok"));
  if(!result.some(example=>example.kind==="failure"))include(scenario(end,"runner",unitId,"0.3초","예외"));
  return result;
}
