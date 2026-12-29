/**
 * 작업 공간 탐색 메뉴와 채팅 패널이 공유하는 선 아이콘이다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
const iconPaths = {
  monitor : "M2 12h5l3-8 4 16 3-8h5",
  dashboard : "M3 4h18v16H3zM3 10h18M10 10v10",
  folder  : "M3 7V5h6l2 2h10v13H3V7Z"                                                    ,
  star    : "m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9L12 3Z" ,
  chat    : "M4 4h16v12H9l-5 4V4Z"                                                       ,
  map     : "M3 3h6v6H3V3Zm12 12h6v6h-6v-6ZM9 6h9v9M6 9v9h9"                             ,
  report  : "M5 3h14v18H5V3Zm3 5h8M8 12h8M8 16h5"                                        ,
  refresh : "M20 8a8 8 0 1 0 0 8M20 3v5h-5"                                              ,
};

export function LineIcon({ kind }: { kind: keyof typeof iconPaths }) {
  return (
    <svg
      width          = "16"
      height         = "16"
      viewBox        = "0 0 24 24"
      fill           = "none"
      stroke         = "currentColor"
      strokeWidth    = "1.5"
      strokeLinecap  = "round"
      strokeLinejoin = "round"
      aria-hidden    = "true"
      focusable      = "false"
    >
      <path d={iconPaths[kind]}/>
    </svg>
  );
}
