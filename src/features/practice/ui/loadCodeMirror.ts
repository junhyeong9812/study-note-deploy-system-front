/** CodeMirror 6 를 부르는 한 곳 — 작업 화면에서만(동적 import). 뼈대(P4-1): 구현 워커가 의존성을 더하고 몸을 쓴다.
 *  돌려주는 꼴은 구현이 정한다(`CodeEditor` 만 쓴다). 테스트는 이 모듈을 갈아 끼워 "못 불러옴"을 본다. */
export async function loadCodeMirror(): Promise<unknown> { throw new Error("P4"); }
