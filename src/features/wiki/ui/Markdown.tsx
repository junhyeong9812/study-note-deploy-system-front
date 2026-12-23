import { useId } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";
import { resolveHref } from "@/features/wiki/lib/links";

/** 서버에서도 그리는 Markdown. `linksInNewTab` = 링크를 새 탭에서 연다(답을 쓰는 화면의 질문 글 — 쓰던 답이 남게).
 *  다른 쪽으로 가는 링크(위키의 글 · http)만 — 앵커 · mailto: 는 지금 탭 그대로. 새 탭이라는 것은 숨긴 글(`aria-describedby`)로 화면 낭독기에 알린다 */
export default function Markdown({ markdown, docPath, linksInNewTab = false }: {
  markdown: string;
  docPath: string;
  linksInNewTab?: boolean;
}) {
  const docDir = docPath.split("/").slice(0, -1).join("/");
  const newTabNoteId = useId();
  return (
    <>
      <div className="markdown">
        <ReactMarkdown
          remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
          rehypePlugins={[rehypeHighlight]}
          components={{
            a: ({ href, children }) => {
              const resolved = resolveHref(href, docDir);
              if (resolved === "") return <>{children}</>;   // 걸러진 주소(javascript: 등) · 위키 밖 — 글자만
              return linksInNewTab && /^(https?:|\/wiki\/)/.test(resolved)
                ? <a href={resolved} target="_blank" rel="noopener noreferrer" aria-describedby={newTabNoteId}>{children}</a>
                : <a href={resolved}>{children}</a>;
            },
          }}
        >
          {markdown}
        </ReactMarkdown>
      </div>
      {linksInNewTab && <span id={newTabNoteId} hidden>새 탭에서 열림</span>}
    </>
  );
}
