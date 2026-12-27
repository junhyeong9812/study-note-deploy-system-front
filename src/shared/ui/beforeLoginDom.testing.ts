/** 테스트 전용 — GitHub 로그인이 없던 때의 화면(main `6464ab6` 를 같은 가짜 답으로 그려 받은 것).
 * 로그인 기능이 꺼진 배포의 화면이 이것과 같아야 한다(설계 I2 · T-I2c). `domLines` 로 다듬은 뒤의 줄들이다.
 * 머리띠는 12-27 에 두 줄로 나누고 그림 단추와 경로의 칸 막대를 둔 꼴이다. 푸터의 안내 쪽 링크는 뒤에 더한 것이다(로그인 상태와 무관하게 늘 있다).
 * 로그인과 상관없이 머리띠 · 모달 · 푸터를 고쳤으면 여기도 함께 고친다. */

/** 요소를 줄마다 하나씩 — 빌드마다 다른 것(클래스의 해시 · useId · 인라인 스타일)과 날마다의 막대 · 경로의 칸 막대의 칸은 뺀다 */
export function domLines(element: Element): string[] {
  return element.outerHTML
    .replace(/<span data-date="[^>]*><\/span>/g, "")
    .replace(/<span data-state="[^>]*><\/span>/g, "")
    .replace(/ style="[^"]*"/g, "")
    .replace(/ (id|aria-labelledby|aria-describedby|aria-controls)="[^"]*"/g, "")
    .replace(/\b_([A-Za-z][A-Za-z0-9]*)_[A-Za-z0-9-]+/g, "$1")
    .replace(/></g, ">\n<")
    .split("\n");
}

/** 머리띠 — 공부 기록이 있는 방문자 */
export const HEADER_BEFORE_LOGIN = [
  "<header class=\"header\">",
  "<div class=\"siteRow\">",
  "<a class=\"brand\" href=\"/\">study-note</a>",
  "<div>",
  "<form>",
  "<div>",
  "<input placeholder=\"노트 검색\" aria-label=\"노트 검색\" value=\"\">",
  "<button type=\"button\" aria-label=\"검색\">",
  "<svg width=\"16\" height=\"16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" aria-hidden=\"true\">",
  "<circle cx=\"7\" cy=\"7\" r=\"4.6\">",
  "</circle>",
  "<path d=\"m10.5 10.5 4 4\">",
  "</path>",
  "</svg>",
  "</button>",
  "</div>",
  "</form>",
  "</div>",
  "<a class=\"navLink shortLabel\" aria-label=\"최근 바뀐 글\" data-short-label=\"최근\" href=\"/recent\">최근 바뀐 글</a>",
  "<a href=\"https://junhyeong9812.github.io/design-reference-hub/\" target=\"_blank\" rel=\"noopener noreferrer\" class=\"navLink referenceLink\">스터디 레퍼런스</a>",
  "<button class=\"toggle\" aria-label=\"테마 자동, 눌러서 변경\" title=\"테마 변경 (자동 → 라이트 → 다크)\">",
  "<svg width=\"16\" height=\"16\" aria-hidden=\"true\">",
  "<circle cx=\"8\" cy=\"8\" r=\"6.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\">",
  "</circle>",
  "<path d=\"M8 1.8a6.2 6.2 0 0 1 0 12.4z\" fill=\"currentColor\">",
  "</path>",
  "</svg>",
  "<span class=\"label\">자동</span>",
  "</button>",
  "</div>",
  "<nav class=\"learningRow\" aria-label=\"학습 메뉴\">",
  "<button type=\"button\" class=\"progressButton\" aria-label=\"공부 기록 열기\" aria-haspopup=\"dialog\">",
  "<span role=\"img\" aria-label=\"최근 30일의 공부량\" class=\"chart headerChart\">",
  "</span>",
  "<span>",
  "<span class=\"pathName\">os </span>9/38<span class=\"meter\" aria-hidden=\"true\">",
  "</span>",
  "</span>",
  "</button>",
  "<a class=\"navLink\" href=\"/review\">복습</a>",
  "<a class=\"navLink\" href=\"/learn\">로드맵 보기</a>",
  "<div class=\"account\">",
  "<button type=\"button\" class=\"userButton sessionButton\" aria-label=\"사용자 정보 열기\" aria-haspopup=\"dialog\">세션 a1b2c3</button>",
  "</div>",
  "</nav>",
  "</header>",
];

/** 공부 기록의 모달 — "나" 탭 */
export const DIALOG_BEFORE_LOGIN = [
  "<div role=\"dialog\" aria-modal=\"true\" tabindex=\"-1\" class=\"dialog\">",
  "<div class=\"dialogHead\">",
  "<h2 class=\"dialogTitle\">공부 기록</h2>",
  "<button type=\"button\" class=\"closeButton\">닫기</button>",
  "</div>",
  "<div role=\"tablist\" aria-label=\"공부 기록의 보기\" class=\"tabList\">",
  "<button type=\"button\" role=\"tab\" aria-selected=\"false\" tabindex=\"-1\" class=\"tab\">기록</button>",
  "<button type=\"button\" role=\"tab\" aria-selected=\"false\" tabindex=\"-1\" class=\"tab\">경로</button>",
  "<button type=\"button\" role=\"tab\" aria-selected=\"true\" tabindex=\"0\" class=\"tab\">나</button>",
  "</div>",
  "<div role=\"tabpanel\" class=\"panel\">",
  "<p class=\"meLabel\">세션 a1b2c3</p>",
  "<p class=\"quiet\">이 브라우저에만 남는 기록입니다. 로그인은 준비 중입니다.</p>",
  "</div>",
  "<div class=\"dialogFoot\">",
  "<a href=\"/learn\">전체 보기</a>",
  "</div>",
  "</div>",
];

/** 푸터 — 방문 고지까지 */
export const FOOTER_BEFORE_LOGIN = [
  "<footer class=\"footer\">",
  "<p class=\"notice\">이 브라우저의 퀴즈 기록(쓴 답 · 채점 · 모델의 의견), 읽음 표시와 문서 질문 대화를 서버에 저장합니다. 쓴 답과 질문은 답을 만드는 모델에 보내며, 로컬 모델이 꺼져 있을 때는 Claude 에 보낼 수 있습니다. 이 브라우저를 구분하는 값은 쿠키에 둡니다. 퀴즈 기록과 읽음 표시는 마지막 방문부터 1년, 대화는 마지막 대화부터 7일이 지나면 지워지고, 그 전에 직접 지울 수 있습니다.</p>",
  "<p class=\"notice\">이 사이트는 방문 통계를 위해 본 화면의 경로(검색어 제외), 방문 시각, 들어온 사이트의 이름, 기기 갈래(데스크톱 · 모바일 · 봇), 접속 주소(IP)와 그날만 쓰는 방문자 구분값을 기록합니다. 방문 기록에는 쿠키를 쓰지 않습니다. 방문 기록은 90일이 지나면 지웁니다. 퀴즈의 '내 기록 지우기'로는 방문 기록이 지워지지 않습니다.</p>",
  "<a href=\"/account/data-notice\">저장하는 정보와 지우는 법</a>",
  "<button type=\"button\" class=\"button\">내 기록 지우기</button>",
  "<p role=\"status\" class=\"message\">",
  "</p>",
  "</footer>",
];

/** "내 기록 지우기"의 확인 */
export const CONFIRMATION_BEFORE_LOGIN = [
  "<div role=\"group\" aria-label=\"내 기록 지우기 확인\" tabindex=\"-1\" class=\"confirmation\">",
  "<p>퀴즈 기록 3개, 읽음 기록 2개와 문서 질문 대화 이력을 지웁니다. <strong>되돌릴 수 없습니다.</strong>",
  "</p>",
  "<div class=\"actions\">",
  "<button type=\"button\" class=\"button\">모두 지우기</button>",
  "<button type=\"button\" class=\"button\">그만두기</button>",
  "</div>",
  "</div>",
];
