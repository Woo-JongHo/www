/** 렌더러 번들이 주입하는 상수를 테스트 모듈 로드 동안만 제공한다. */
import type { AppBuildInfo } from "../../src/platform/model/build-info";
const key = "__WWW_BUILD_INFO__";
const previous = Object.getOwnPropertyDescriptor(globalThis, key);
const info: AppBuildInfo = { version: "1", dirty: false, label: "fixture-build", commit: "abc", sourceDigest: "def" };
if (!previous) Object.defineProperty(globalThis, key, { value: info, configurable: true });
export function restoreBuild() {
  if (!previous) Reflect.deleteProperty(globalThis, key);
}
