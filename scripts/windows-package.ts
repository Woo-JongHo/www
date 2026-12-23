import { packager } from "@electron/packager";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") throw new Error("Windows 산출물은 Windows 네이티브 환경에서 제작합니다.");
const root  = resolve  (                dirname(fileURLToPath(import.meta.url)), ".."                ) ;
// 패키지는 현재 구조도를 산출물에 포함하지만, 검증 체크아웃의 추적 snapshot을 재정렬해선 안 된다.
// verification 표식은 검사 전용 식별자이므로 배포 후보의 깨끗한 식별에는 쓰지 않는다.
const build = spawnSync("bun.exe", ["run", "build.ts", "--inline-architecture"], { cwd: root, stdio: "inherit", shell: false }) ;
if (build.error) throw build.error;
if (build.status !== 0) throw new Error(`빌드 실패: ${build.status ?? build.signal}`);
const outputs = await packager({
  dir       : root                                      ,
  name      : "WWW-Electron"                            ,
  platform  : "win32"                                   ,
  arch      : "x64"                                     ,
  out       : resolve(root, ".www", "packages")         ,
  overwrite : true                                      ,
  prune     : true                                      ,
  ignore    : /^\/(data|spikes|test|docs|\.git|\.www|\.agents|skill-library)(\/|$)/ ,
});
for (const output of outputs) console.log(`Windows 패키지: ${output}`);
