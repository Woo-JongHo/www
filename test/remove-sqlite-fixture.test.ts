/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeSqliteFixture } from "./fixtures/remove-sqlite-fixture";

test("준비된 SQL 문을 실행하고 닫은 DB의 임시 폴더를 삭제한다", async () => {
  const directory = mkdtempSync(join(tmpdir(), "www-sqlite-close-"));

  const db = new DatabaseSync(join(directory, "fixture.sqlite"));
  try {
    expect(db.prepare("SELECT 1 AS value").get()?.value).toBe(1);
  } finally {
    db.close();
    await removeSqliteFixture(directory);
  }
  expect(existsSync(directory)).toBe(false);
});

test("Windows에서 일시적인 잠금이 풀리면 즉시 정리를 마친다", async () => {
  let attempts = 0;
  await removeSqliteFixture("fixture", "win32", async () => {
    if (++attempts === 1) throw Object.assign(new Error("잠금"), { code: "EBUSY" });
  });
  expect(attempts).toBe(2);
});

for (const [platform, code, expected] of [
  ["win32", "EBUSY", 4],
  ["win32", "EACCES", 1],
  ["darwin", "EBUSY", 1],
] as const) {
  test(`${platform}의 ${code} 오류는 총 ${expected}회 시도 후 원본을 전달한다`, async () => {
    const error = Object.assign(new Error("삭제 실패"), { code });

    let attempts = 0;
    const result = removeSqliteFixture("fixture", platform, async () => {
      attempts++;
      throw error;
    });
    await expect(result).rejects.toBe(error);
    expect(attempts).toBe(expected);
  });
}
