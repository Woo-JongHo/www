/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
export const MAX_PROMPT_CHARS     = 100_000;
export const MAX_CHAT_IMAGES      = 8;
export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024;

// 파일 선택기와 Native가 같은 형식 목록을 사용한다. 헤더는 앞 12바이트를 바이트 문자열로 읽는다.
const CHAT_IMAGE_FORMATS = [
  { mime: "image/png",  label: "PNG",  header: /^\x89PNG\r\n\x1a\n/ },
  { mime: "image/jpeg", label: "JPEG", header: /^\xff\xd8\xff/ },
  { mime: "image/webp", label: "WebP", header: /^RIFF[\s\S]{4}WEBP/ },
];

export const CHAT_IMAGE_TYPES: readonly string[] = CHAT_IMAGE_FORMATS.map(format => format.mime);
export const CHAT_IMAGE_REQUIREMENT = `${MAX_CHAT_IMAGE_BYTES / (1024 * 1024)}MiB 이하의 ${CHAT_IMAGE_FORMATS.map(format => format.label).join(", ")} 이미지만`;

export function validateChatImage(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new Error(`${CHAT_IMAGE_REQUIREMENT} 보낼 수 있습니다.`);
  if (typeof value !== "string" || value.length > Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4 + 32) throw invalid();
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match?.[2]) throw invalid();
  const format = CHAT_IMAGE_FORMATS.find(item => item.mime === match[1]);
  if (!format) throw invalid();
  const data = match[2];
  if (data.length % 4 !== 0) throw invalid();
  // 문자 집합과 패딩 위치는 위에서 검사했다. 마지막 묶음만 왕복해 남는 비트까지 확인한다.
  const tail = data.slice(-4);
  const last = atob(tail);
  if (btoa(last) !== tail || (data.length / 4 - 1) * 3 + last.length > MAX_CHAT_IMAGE_BYTES) throw invalid();
  if (!format.header.test(atob(data.slice(0, 16)))) throw invalid();
  return value;
}

export function validateChatImages(value: unknown): string[] {
  if (value === undefined) return [];
  const images = Array.isArray(value) ? value : [value];
  if (images.length > MAX_CHAT_IMAGES) throw new Error(`이미지는 메시지당 ${MAX_CHAT_IMAGES}장까지 보낼 수 있습니다.`);
  return Array.from(images, image => {
    const valid = validateChatImage(image);
    if (!valid) throw new Error("유효한 이미지를 첨부해 주세요.");
    return valid;
  });
}
