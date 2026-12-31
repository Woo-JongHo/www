import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveChatLinkWindow } from "../src/app/main/chat-link-window";

const folders: string[] = [];
async function fixture() {
  const parent = await mkdtemp(join(tmpdir(), "www-chat-link-"));
  folders.push(parent);
  const project = join(parent, "project");
  await mkdir(project);
  return { parent, project };
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

describe("채팅 링크 별도 창의 main 입력 검증", () => {
  test("HTTP(S) 주소를 정규화하고 위험한 스킴과 웹 인증정보를 거부한다", async () => {
    expect(await resolveChatLinkWindow("HTTPS://example.com", [])).toEqual({ ok: true, kind: "web", url: "https://example.com/" });
    for (const link of ["javascript:alert(1)", "https://user:pass@example.com", "data:text/html,hello"]) {
      expect((await resolveChatLinkWindow(link, [])).ok).toBe(false);
    }
  });

  test("허용 폴더의 HTML과 PNG는 원본 파일 주소 대신 격리 문서로 만든다", async () => {
    const { project } = await fixture();
    const html = join(project, "비교 시안.html");
    const png = join(project, "시안.png");
    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/ayyp8kAAAAASUVORK5CYII=", "base64");
    await writeFile(html, "<!doctype html><h1>비교</h1>");
    await writeFile(png, pixel);
    const artifact = await resolveChatLinkWindow(pathToFileURL(html).href, [project]);
    expect(artifact.ok).toBe(true);
    if (!artifact.ok) return;
    const rendered = Buffer.from(artifact.url.split(",")[1], "base64").toString("utf8");
    expect(rendered).toContain("default-src 'none'");
    expect(rendered).toContain("<h1>비교</h1>");
    expect(await resolveChatLinkWindow(png, [project])).toEqual({ ok: true, kind: "local", url: "data:image/png;base64," + pixel.toString("base64") });
  });

  test("누락, 다른 폴더, 실제 경로가 폴더 밖인 링크, 다른 파일 형식을 거부한다", async () => {
    const { parent, project } = await fixture();
    const outside = join(parent, "secret.html");
    const alias = join(project, "alias.html");
    await writeFile(outside, "외부 파일");
    await symlink(outside, alias);
    await writeFile(join(project, "broken.png"), "잘못된 PNG");
    expect(await resolveChatLinkWindow(join(project, "missing.html"), [project])).toMatchObject({ ok: false, message: expect.stringContaining("찾을 수 없습니다") });
    for (const link of [outside, alias, join(project, "broken.png"), join(project, "binary.exe")]) {
      expect((await resolveChatLinkWindow(link, [project])).ok).toBe(false);
    }
  });

  test("절대 경로의 퍼센트 기호와 file URL의 인코딩을 구분한다", async () => {
    const { project } = await fixture();
    const literal = join(project, "100%20.html");
    const spaces = join(project, "100 .html");
    const fragment = join(project, "시안 #.html");
    for (const file of [literal, spaces, fragment]) await writeFile(file, `<p>${file}</p>`);
    for (const [input, expected] of [[literal, literal], [spaces, spaces], [pathToFileURL(fragment).href, fragment]]) {
      const target = await resolveChatLinkWindow(input, [project]);
      expect(target.ok).toBe(true);
      if (target.ok) expect(Buffer.from(target.url.split(",")[1], "base64").toString()).toContain(`<p>${expected}</p>`);
    }
  });
});
