import { rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const removeTree = (path: string) => rm(path, { recursive: true, force: true });

export async function removeSqliteFixture(directory: string, platform = process.platform, remove = removeTree) {
  for (let attempt = 0; ; attempt++) {
    try {
      await remove(directory);
      return;
    } catch (error) {
      if (platform !== "win32" || attempt >= 3 || !(error instanceof Error) || !("code" in error) || error.code !== "EBUSY") {
        throw error;
      }
      // Bun 1.4에서는 close() 후에도 준비된 SQL 문의 파일 핸들이 GC까지 남을 수 있다.
      if (attempt === 0 && typeof Bun !== "undefined") Bun.gc(true);
      await delay(50 * (attempt + 1));
    }
  }
}
