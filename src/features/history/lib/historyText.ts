/** 글 이력의 글자 — 커밋 제목과 시각을 화면에 보이는 꼴로 */

const TITLE_LIMIT = 200;
const CONTROL_OR_FORMAT_CHARACTERS = /[\p{Cc}\p{Cf}]/gu;
const MAIL_ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g;

/** 커밋 제목 — 메일 주소는 `[메일 가림]`, 제어 문자(Cc) · 서식 문자(Cf — 글 방향 뒤집기 · 폭 없는 빈칸 등)는 빼고, 200자를 넘으면 200자에서 자르고 `…`. 글로만 그린다(HTML 을 해석하지 않는다) */
export function displayCommitTitle(title: unknown): string {
  const cleaned = String(title ?? "").replace(MAIL_ADDRESS, "[메일 가림]").replace(CONTROL_OR_FORMAT_CHARACTERS, "");
  const characters = [...cleaned];
  return characters.length > TITLE_LIMIT ? `${characters.slice(0, TITLE_LIMIT).join("")}…` : cleaned;
}

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 커밋 시각(오프셋이 붙은 ISO 8601)을 서울의 `YYYY-MM-DD` · `HH:mm` 으로. 읽을 수 없으면 null */
export function seoulDateTime(at: unknown): { date: string; time: string } | null {
  const instant = Date.parse(String(at ?? ""));
  if (Number.isNaN(instant)) return null;
  const seoul = new Date(instant + SEOUL_OFFSET_MS).toISOString();
  return { date: seoul.slice(0, 10), time: seoul.slice(11, 16) };
}
