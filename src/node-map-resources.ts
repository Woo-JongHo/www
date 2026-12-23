/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, posix, relative, resolve, win32 } from "node:path";
import { parseEnv } from "node:util";
import type { MapIO } from "./shared";
import { parseDocument } from "yaml";

const legacy = {
  archive:"TEMP", fallbackTemp:"03_임시파일", split:"면장분할", origin:"원산지증명기초자료.xlsx", originSheet:"아이템정리",
  inputs:{data:"DataDir",co:"Input_CO",invoice:"Input_Invoice",bl:"Input_BL",extra:"Input_Extra"},
  categories:{co_path:"면장",invoice_path:"인보이스",bl_path:"BL"}
};
type ResourceConfig=typeof legacy;

function object(value:unknown): Record<string,unknown> {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw Error("FTA 입출력 설정의 대응표가 필요합니다.");
  return Object.fromEntries(Object.entries(value));
}
function folder(value:unknown):string {
  if (typeof value!=="string" || !value.trim() || value==="." || value===".." || /[\\/<>:"|?*\u0000-\u001f]/.test(value))
    throw Error("FTA 입출력 설정에 유효한 하위 이름이 필요합니다.");
  return value;
}

export function mapResourceConfig(source?:Buffer):ResourceConfig {
  if (!source) return legacy;
  const yaml=parseDocument(source.toString("utf8"),{strict:true,uniqueKeys:true});
  if(yaml.errors.length) throw Error("FTA 입출력 YAML 형식을 확인하세요.");
  const document=object(yaml.toJS({maxAliasCount:256}));
  const runtime=object(document.process??document);
  const profile=object(object(runtime.profiles)[String(runtime.default_profile??"operation")]);
  const tasks=object(profile.tasks);
  const cleanup=object(tasks.cleanup);
  const settings=object(cleanup.values);
  const categories=object(object(cleanup.mappings).archive_specs);
  const declared=object(object(object(tasks.setting).mappings).input_path_keys);
  const items=object(object(tasks.items).values);
  const inputs={...legacy.inputs};
  const split = object(object(tasks.setting).values).split_folder;
  for(const role of Object.keys(inputs) as (keyof typeof inputs)[]){
    const matches=Object.entries(declared).filter(([,target])=>target===role);
    const key=matches[0]?.[0];
    if(matches.length!==1 || !key || !isPathKey(key)) throw Error("FTA 입력 경로 대응표 확인 필요: "+role);
    inputs[role]=key;
  }
  return {
    inputs,archive:folder(settings.archive_folder), fallbackTemp:folder(settings.fallback_temp_folder),
    split:split === undefined ? "" : folder(split),
    origin:folder(items.origin_filename),originSheet:typeof items.origin_sheet==="string" && items.origin_sheet.trim() || legacy.originSheet,
    categories:{co_path:folder(categories.co_path),invoice_path:folder(categories.invoice_path),bl_path:folder(categories.bl_path)}
  };
}

type Resource = Omit<MapIO,"direction">;
const data=(id:string,label:string):Resource=>({id,label,kind:"data"});
const external=(id:string,label:string,boundary=false,condition?:string):Resource=>({id,label,kind:"external",boundary,condition});
const directory=(key:string,label:string,boundary=true,condition?:string):Resource=>({id:key,label,kind:"folder",pathKey:key,boundary,condition});
const source = {
  master:directory("DataDir","원산지 기초자료"), co:directory("Input_CO","면장"), invoice:directory("Input_Invoice","인보이스"),
  bl:directory("Input_BL","BL",true,"BL이 있는 신고 건"),extra:directory("Input_Extra","추가 첨부",true,"기초자료 PDF 첨부 시"),
  result:directory("ResultDir","결과 폴더 설정",false),
  list:data("worklist","신고 건별 작업 목록"), coFields:data("co_fields","면장 추출값"), invoiceFields:data("invoice_fields","인보이스 추출값"),
  blFields:data("bl_fields","BL 선적·운송 정보"),session:data("driver","Edge 브라우저 세션"),codes:data("codes","품목 코드별 금액·비율"),
  matches:data("origin_matches","발행 대상 및 HS 코드 대응표"),weight:data("weights","품목별 총중량"),calc:data("items","물품내역 입력값")
};
type UnitResources=readonly [readonly Resource[],readonly Resource[]];

function mappings(cfg:ResourceConfig):Record<string,UnitResources> {
  const humanOwner="제출 담당 미기록 · 누락 시 현장 담당자 확인";
  const inputFolders="01_원산지입력데이터/";
  const guides={
    data:{folder:"00_원산지기초자료",format:cfg.origin+" · "+cfg.originSheet+" 시트",owner:humanOwner},
    co:{folder:inputFolders+"01_면장",format:"수출신고필증 PDF · 예: 예시번호.pdf",owner:humanOwner},
    invoice:{folder:inputFolders+"02_인보이스",format:"인보이스·포장명세 Excel · 예: 예시번호.xlsx",owner:humanOwner},
    bl:{folder:inputFolders+"03_BL",format:"BL이 있는 건만 · 예: 2026-1184_PANCON VICTORY 2620W.pdf",owner:humanOwner},
    extra:{folder:inputFolders+"04_첨부파일",format:"기초자료에 내장된 증빙 PDF · 예: WB151000000900.pdf",owner:"RPA가 기초자료에서 추출해 저장"}
  };
  const mapped=(resource:Resource,role:keyof ResourceConfig["inputs"]):Resource=>({...resource,pathKey:cfg.inputs[role],guide:guides[role]});
  const master=mapped(source.master,"data"), co=mapped(source.co,"co"), invoice=mapped(source.invoice,"invoice");
  const bl=mapped(source.bl,"bl"), extra=mapped(source.extra,"extra");
  const {result,list,coFields,invoiceFields,blFields,session,codes,matches,weight,calc}=source;
  const invoiceFile={...invoice,kind:"file" as const,label:"신고 건 인보이스 파일",boundary:false};
  const coFile={...co,kind:"file" as const,label:"신고 건 면장 PDF",boundary:false};
  const blFile={...bl,kind:"file" as const,label:"신고 건 BL 파일",boundary:false};
  const origin:Resource={id:"origin_xlsx",label:"원산지증명 기초자료",kind:"file",pathKey:"DataDir",relative:cfg.origin};
  const pdf:Resource={id:"origin_pdf",label:"기초자료에서 추출한 첨부 PDF",kind:"file",condition:"내장 PDF가 있는 품목",pathKey:"Input_Extra",boundary:true};
  const portal=external("portal","UNI-PASS FTA 신청 화면");
  const overview=external("overview","UNI-PASS 신청개요");
  const common=external("common","UNI-PASS 공통사항");
  const goods=external("goods","UNI-PASS 물품내역");
  const registered=data("saved","신고 건별 임시저장 결과");
  const userSettings=data("settings","운영 설정");
  const attachmentPlan=data("attachment","첨부서류 목록");
  const ref=data("master_reference","확인된 기초자료 파일");
  const archive=(id:keyof ResourceConfig["categories"],condition:string):Resource=>({
    id:"archive_"+id,label:"보관 "+cfg.categories[id],kind:"folder",boundary:true,pathKey:"TempDir",
    relative:cfg.archive+"/"+cfg.categories[id],condition
  });
  return {
    "p1.t1.u1.setup":[[userSettings,master,co,invoice,bl,extra,result],[data("paths","확인한 업무 경로")]],
    "p1.t1.u2.require":[[master,co,invoice,bl],[ref]],
    "p1.t1.u3.worklist":[[co,invoice,bl],[list]],
    "p1.t2.u1.co":[[list,coFile],[coFields]],
    "p1.t3.u1.invoice":[[list,invoiceFile],[invoiceFields]],
    "p1.t3.u2.codemap":[[invoiceFile,ref],[data("codemap","인보이스·기초자료 코드맵")]],
    "p1.t4.u1.bl":[[list,blFile],[blFields]],
    "p1.t5.u1.open":[[data("profile","등록한 Edge 프로필")],[session]],
    "p1.t5.u2.login":[[session,data("credentials","UNI-PASS 로그인 정보")],[external("login","로그인 요청")]],
    "p1.t5.u3.cert":[[session,data("cert","공동인증서")],[external("authenticated","인증된 UNI-PASS 세션")]],
    "p1.t5.u4.fta":[[session],[portal]],
    "p1.t6.u1.seqno":[[portal],[data("seqno","신청번호")]],
    "p1.t6.u2.customs":[[overview,userSettings],[external("customs","신청세관 선택")]],
    "p1.t6.u3.applicant":[[overview,userSettings],[external("applicant","신청인 구분 선택")]],
    "p1.t6.u4.agreement":[[overview,invoiceFields],[external("agreement","국가별 FTA 협정 선택")]],
    "p1.t6.u5.save":[[overview],[external("saved_overview","UNI-PASS 신청개요 임시저장",true)]],
    "p1.t7.u1.tab":[[portal],[common]],
    "p1.t7.u2.exporter":[[common,userSettings],[external("exporter","수출자 선택")]],
    "p1.t7.u3.manufacturer":[[common,coFields],[external("manufacturer","생산자 선택")]],
    "p1.t7.u4.importer":[[common,coFields],[external("importer","수입자 선택")]],
    "p1.t7.u5.cert_no":[[common,userSettings],[external("certno","인증수출업체 번호 검증")]],
    "p1.t7.u6.export_decl":[[common,coFields],[external("decl","수출증빙 조회 결과")]],
    "p1.t7.u7.transport":[[common,invoiceFields,{...blFields,condition:"BL이 있는 신고 건"}],[external("transport","포장기호·운송 정보 입력")]],
    "p1.t7.u8.invoice_no":[[common,invoiceFields],[external("invoice_no","송품장번호·발행일 입력")]],
    "p1.t7.u9.signature":[[common],[external("signature","등록 서명이미지 선택")]],
    "p1.t7.u10.attachment":[[common,invoiceFile,blFile,ref,extra],[{...pdf,pathKey:cfg.inputs.extra},attachmentPlan,external("attachments","UNI-PASS 첨부서류 입력")]],
    "p1.t7.u11.save":[[common],[external("saved_common","UNI-PASS 공통사항 임시저장",true)]],
    "p1.t8.u1.codes":[[invoiceFile],[codes]],
    "p1.t8.u2.origin":[[origin,codes],[matches]],
    "p1.t8.u3.pdf":[[origin,matches],[pdf]],
    "p1.t8.u4.weight":[[invoiceFile,matches],[weight]],
    "p1.t8.u5.calc":[[coFields,codes,matches,weight],[calc]],
    "p1.t8.u6.tab":[[portal],[goods]],
    "p1.t8.u7.load":[[goods,coFields],[external("registered_items","수출신고 물품 목록 불러오기")]],
    "p1.t8.u8.items":[[goods,calc,data("pdf_by_code","품목별 첨부 PDF 연결")],[external("updated_items","발행 대상 물품내역 입력")]],
    "p1.t8.u9.save":[[goods],[external("saved_items","UNI-PASS 물품내역 임시저장",true)]],
    "p1.t9.u1.notify":[[registered,data("timing","Unit 수행시간"),userSettings],
      [external("report_email","처리 결과 메일",true,"결과 메일 발송 설정 시"),external("timing_email","수행속도 메일",true,"개발 수신자 설정 시")]],
    "p1.t10.u1.archive":[[list,registered,coFile,invoiceFile,blFile],[
      archive("co_path","완료된 일반·분할 마감 건"),archive("invoice_path","완료된 신고 건"),archive("bl_path","완료된 신고 건에 BL이 있을 때"),
      ...(cfg.split ? [{id:"split_archive",label:"분할 면장 임시 보관",kind:"folder",pathKey:cfg.inputs.co,relative:cfg.split,boundary:true,condition:"분할 1차·중간 건"} satisfies Resource] : []),
      data("input_archive","파일 이동·중복·건너뜀·실패 집계")]]
  };
}

export function resourcesForUnit(id:string, config=legacy):MapIO[] {
  const resources=mappings(config)[id];
  if(!resources)return [];
  const [input,output]=resources;
  return [...input.map(r=>({...r,direction:"input" as const})),...output.map(r=>({...r,direction:"output" as const}))];
}

const pathKeys=["DataDir","Input_CO","Input_Invoice","Input_BL","Input_Extra","InputDir","ResultDir","TempDir","LogDir"] as const;

function isPathKey(key:string){
  return (pathKeys as readonly string[]).includes(key) ||
    (/^Input_[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) && !/pass|token|secret|credential|auth|private|pwd/i.test(key));
}

// 등록 폴더 밖으로 이어지는 링크나 대용량 파일에서 설정을 가져오지 않는다.
async function settingsFile(root:string,name:string) {
  const file=join(root,name);
  try{
    const info=await lstat(file);
    if(!info.isFile() || info.nlink!==1 || info.size>256*1024 || relative(root,await realpath(file))!==name) return "";
    return (await readFile(file,"utf8")).replace(/^\uFEFF/,"");
  }catch{return "";}
}

export async function localMapPaths(root:string,config?:ResourceConfig):Promise<Record<string,string>> {
  const base=await realpath(root).catch(()=>null);
  if(!base)return {};
  const [settings,envText]=await Promise.all([settingsFile(base,join("input","config.txt")),settingsFile(base,".env")]);
  if(!settings)return {};
  const values=new Map<string,string>();
  for(const line of settings.split(/\r?\n/)){
    const split=line.indexOf("=");
    if(split>0 && !line.trimStart().startsWith("#"))values.set(line.slice(0,split).trim(),line.slice(split+1).trim());
  }
  if(!config){
    const text=(await settingsFile(base,join("config","internal.yaml"))) || (await settingsFile(base,join("config","process1.yaml")));
    try {config=mapResourceConfig(text?Buffer.from(text):undefined);} catch {return {};}
  }
  const env=parseEnv(envText);
  const paths:Record<string,string>={};
  for(const key of new Set([...pathKeys,...Object.values(config.inputs)])){
    const value=process.env["FTA_"+key]||env["FTA_"+key]||values.get(key);
    if(!value || /[\u0000-\u001f]/.test(value))continue;
    paths[key]=win32.isAbsolute(value)||isAbsolute(value)?value:resolve(base,value);
  }
  if(!paths.TempDir){
    const folders=[config.inputs.co,config.inputs.invoice,config.inputs.bl].map(key=>paths[key]).filter(Boolean);
    if(folders.length){
      const api=/^[A-Z]:|^\\\\/i.test(folders[0])?win32:posix;
      const parents=folders.map(f=>api.dirname(api.normalize(f)));
      if(parents.every(p=>p===parents[0])){
        paths.TempDir=api.join(api.dirname(parents[0]),config.fallbackTemp);
      }
    }
  }
  return paths;
}
