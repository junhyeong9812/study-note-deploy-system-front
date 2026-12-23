import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";
import { resolveHref } from "@/features/wiki/lib/links";

/** 서버에서도 그리는 Markdown. `linksInNewTab` = 링크를 새 탭에서 연다(답을 쓰는 화면의 질문 글 — 쓰던 답이 남게) */
export default function Markdown({ markdown, docPath, linksInNewTab = false }: {
  markdown: string;
  docPath: string;
  linksInNewTab?: boolean;
}) {
  const docDir = docPath.split("/").slice(0, -1).join("/");
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          a: ({ href, children }) => {
            const resolved = resolveHref(href, docDir);
            if (resolved === "") return <>{children}</>;   // 걸러진 주소(javascript: 등) · 위키 밖 — 글자만
            return linksInNewTab
              ? <a href={resolved} target="_blank" rel="noopener noreferrer">{children}</a>
              : <a href={resolved}>{children}</a>;
          },
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
