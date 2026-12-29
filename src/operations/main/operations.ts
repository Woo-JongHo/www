/**
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { OperationsCommand, OperationsSnapshot } from "../../contracts/model/operations";
import type { DashboardSnapshot } from "../../contracts/model/dashboard";
import { initFta, importFtaLogs, monitoring, resolveFta } from "./operations-fta";
import { initItems, collectItems, listItems, listItemSources, pinItem } from "./operations-items";
import { syncOperations, rememberEmptyOperations, operationsSyncedAt } from "./operations-sync";

export function commandFrom(value:unknown): OperationsCommand {
  if (!value || typeof value !== "object" || !("action" in value)) throw Error("대시보드 요청이 올바르지 않습니다.");
  const action=value.action;
  switch(action) {
    case "read": case "collect": case "choose": case "pull": case "publish": return {action};
    case "resolve": case "pin":
      if ("id" in value && typeof value.id==="string" && value.id.length>0 && value.id.length<=2048) {
        if(action==="resolve") return {action,id:value.id};
        if("pinned" in value && typeof value.pinned==="boolean") return {action,id:value.id,pinned:value.pinned};
      }
  }
  throw Error("지원하지 않는 대시보드 요청입니다.");
}

export function operationsService(userData:string) {
  const file=join(userData,"operations.sqlite3");
  const directoryFile=join(userData,"fta-log-directory.txt");
  let queue=Promise.resolve();
  return function execute(command:OperationsCommand, context:{
    check():void; choose():Promise<string|null>; dashboard():Promise<DashboardSnapshot>
  }):Promise<OperationsSnapshot> {
    const result=queue.then(async()=>{
      context.check();
      let message:string|null=null;
      if(command.action==="pull") message=await syncOperations(file,"pull");
      let directory=existsSync(directoryFile)?readFileSync(directoryFile,"utf8"):null;
      if(command.action==="choose"){
        const selected=await context.choose();
        context.check();
        if(selected){
          writeFileSync(directoryFile+".tmp",selected,{encoding:"utf8",mode:0o600});
          renameSync(directoryFile+".tmp",directoryFile);
          directory=selected;
        } else message="폴더 선택을 취소했습니다.";
      }
      const fresh=!existsSync(file);
      const schema=new DatabaseSync(file);
      try {initFta(schema);initItems(schema);} finally {schema.close();}
      if(fresh) rememberEmptyOperations(file);
      if(command.action==="publish") message=await syncOperations(file,"publish");
      const db=new DatabaseSync(file);
      try {
        if(command.action==="collect"){
          const snapshot=await context.dashboard();
          context.check();
          await collectItems(db,snapshot);
        }
        if(directory && (command.action==="collect" || command.action==="choose" && !message)) await importFtaLogs(db,directory);
        if(command.action==="pin") pinItem(db,command.id,command.pinned);
        if(command.action==="resolve") resolveFta(db,command.id);
        context.check();
        return {items:listItems(db),sources:listItemSources(db),fta:monitoring(db),hasDirectory:!!directory,syncedAt:operationsSyncedAt(file),message};
      } finally {db.close();}
    });
    queue=result.then(()=>{},()=>{});
    return result;
  };
}
