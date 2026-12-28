import Link from "next/link";
import button from "@/shared/ui/button.module.css";
import { notFound } from "next/navigation";
import WikiView, { FolderView, SubjectView } from "@/features/wiki/ui/WikiView";
import Markdown from "@/features/wiki/ui/Markdown";
import PaneReader from "@/features/wiki/ui/PaneReader";
import { BackendError, backendGet, type DocData, type TreeData } from "@/shared/api/backend";
import { serverRequestId } from "@/shared/api/requestId";
import { CHAPTER_KINDS, findNode, isAnswerDocPath, openableDoc, otherDocs } from "@/features/wiki/lib/tree";
import { documentsToLoad, isHistoryPost, isHistoryStudyDocPath, withHistoryPostOnly } from "@/features/wiki/lib/subjectDocuments";
import { quizTopicOf } from "@/features/quiz/lib/csTopic";
import CsTopicView from "@/features/quiz/ui/CsTopicView";
import { loadSummarySections } from "@/features/quiz/lib/loadSummarySections";
import { loadTopicPlace, type TopicPlace } from "@/features/learning/lib/learningPaths";
import TopicPathLine from "@/features/learning/ui/TopicPathLine";
import { studyTopicAvailable } from "@/features/study/lib/loadStudyTopic";
import ReadingMarkButton, { StudyTopicEnd } from "@/features/learning/ui/ReadingMarkButton";
import QuizPanel from "@/features/quiz/ui/QuizPanel";
import PracticeList from "@/features/practice/ui/PracticeList";
import OldRevisionView from "@/features/history/ui/OldRevisionView";
import { loadDocAt, loadDocHistory, type DocRevision } from "@/features/history/lib/historyCache";

export const dynamic = "force-dynamic";

type WikiPageProps = {
  params: Promise<{ slug: string[] }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;   // `at` — 옛 판 보기(없으면 지금 판)
};

/** 옛 판의 주소(`?at=`)는 색인하지 않고, 정본은 지금 판 */
export async function generateMetadata({ params, searchParams }: WikiPageProps) {
  const { slug } = await params;
  const query = searchParams ? await searchParams : {};
  if (query.at === undefined) return {};
  return { robots: { index: false, follow: false }, alternates: { canonical: `/wiki/${slug.join("/")}` } };
}

const COMMIT_SHA = /^[0-9a-f]{40}$/;

/** 옛 판 보기 — `at` 은 커밋 40자 하나이고 그 글의 이력에 있는 판이어야 한다(트리 · 블롭의 ID 로 숨김 글을 읽지 못하게).
 *  지금 트리에 있고 정답이 아닌 글만, 그 판의 경로(이름이 바뀌었으면 옛 이름)로 읽는다. 퀴즈 · 채팅은 그리지 않는다. */
async function OldRevisionPage({ currentPath, at, requestId }: { currentPath: string; at: string | string[]; requestId: string }) {
  if (typeof at !== "string" || !COMMIT_SHA.test(at)) notFound();
  const docPath = `${currentPath}.md`;
  if (isHistoryStudyDocPath(docPath)) notFound();   // 변천사 편의 학습용 글은 옛 판도 없는 글
  const treeData = await backendGet<TreeData>("/api/tree", requestId);
  if (openableDoc(treeData.tree, docPath) === null) notFound();
  const folderPath = currentPath.split("/").slice(0, -1).join("/");
  const folder = findNode(treeData.tree, folderPath) ?? treeData.tree;

  let revision: DocRevision | null = null;
  let markdown: string | null = null;
  let missing = false;
  try {
    const history = await loadDocHistory(docPath, requestId);
    revision = history.revisions.find((candidate) => candidate.sha === at) ?? null;
    if (revision === null || isAnswerDocPath(revision.path) || isHistoryStudyDocPath(revision.path)) missing = true;   // 옛 이름이 정답 글이던 판 — backend 를 부르기 전의 한 겹
    else {
      const doc = await loadDocAt(revision.path, at, requestId);
      // 판정은 backend 의 답(doc_kind)으로 — 쥠에서 꺼낸 답도 매번 본다
      if (doc.doc_kind === "answer") missing = true;
      else markdown = doc.markdown;
    }
  } catch (error) {
    if (error instanceof BackendError && (error.status === 404 || error.status === 422)) missing = true;
    else revision = null;   // 이력 · 옛 판을 받지 못함 — 쪽은 서고 안내만
  }
  if (missing) notFound();
  const body = <OldRevisionView currentHref={`/wiki/${currentPath}`} revision={revision} markdown={markdown} />;
  return <WikiView treeData={treeData} folder={folder} folderPath={folderPath} currentPath={currentPath} body={body} chatDocPath={null} />;
}

/** app = 라우팅만 — 노드 판별·데이터 로드 후 feature View에 위임 */
export default async function WikiPage({ params, searchParams }: WikiPageProps) {
  const { slug } = await params;
  const requestId = await serverRequestId();   // 들어온 추적의 ID — 이 쪽의 모든 backend 호출에(fetchDoc · 옛 판 보기 포함)
  const currentPath = slug.map(decodeURIComponent).join("/");
  const query = searchParams ? await searchParams : {};
  if (query.at !== undefined) return OldRevisionPage({ currentPath, at: query.at, requestId });
  const treeData = await backendGet<TreeData>("/api/tree", requestId);
  const found = findNode(treeData.tree, currentPath);
  // 변천사 편은 트리가 무엇을 주든 post.md 하나만 있는 주제로 — 질문 · 정답 · 그 밖의 글을 그리지도 가져오지도 않는다(단일 글 리더)
  const node = found ? withHistoryPostOnly(found) : null;

  const fetchDoc = (path: string) =>
    backendGet<DocData>(`/api/doc?path=${encodeURIComponent(path)}`, requestId);

  let chatDocPath: string | null = null;   // 채팅 컨텍스트 문서 (이슈 #25)
  // 사이드바 기준 폴더: 폴더면 자신, 주제/문서면 부모
  const folderPath = node && !node.is_subject
    ? currentPath
    : currentPath.split("/").slice(0, -1).join("/");
  const folder = findNode(treeData.tree, folderPath) ?? treeData.tree;

  const quizTopic = node ? quizTopicOf(node) : null;   // cs 주제면 그 주제 값, 아니면 null
  let body;
  let wide = false;                        // 본문 폭 캡·패딩 제거(분할 리더 · cs 주제 화면)
  let singleDoc: { path: string; markdown: string } | null = null;   // 단일 문서 → 분할 리더
  let singleDocPlace: TopicPlace | null = null;   // 단일 글의 주제(history 의 편)가 경로에서 선 자리 — 경로 밖 · 조회 실패면 null
  if (node && !node.is_subject) {
    // 폴더 콘텐츠 = 그 폴더의 README (사양: 하위 나열은 사이드바 몫)
    const readme = node.docs.find((doc) => doc.path.endsWith("README.md"));
    if (readme) {
      const doc = await fetchDoc(readme.path);
      chatDocPath = doc.path;
      body = <Markdown markdown={doc.markdown || "*빈 README*"} docPath={doc.path} />;
    } else {
      body = <FolderView node={node} />;   // README 없는 폴더는 목록 폴백
    }
  } else if (node && quizTopic !== null) {
    // cs 주제 = 정리 글 · 퀴즈 · 질문 칸. 정리 문서만 가져온다 — 질문은 퀴즈가 내고, 정답은 답을 낸 뒤에만 퀴즈가 보인다.
    // 채팅은 CsTopicView 안의 질문 칸 하나 — LayoutShell 에는 넘기지 않는다(넘기면 오른쪽 aside 와 둘이 된다).
    // 경로 줄(학습 경로에서 이 주제의 자리) — 경로 밖 · 조회 실패면 없다. 정리 글의 절 — 받지 못하면 글을 한 덩어리로.
    // 단계 학습(`/study/<주제>`) — 학습 콘텐츠가 있다고 답했을 때만 링크(그 밖은 링크 없이 지금 화면). 넷을 함께 기다린다
    const [summaryRef] = documentsToLoad(node);
    const [summary, summarySections, topicPlace, studyAvailable] = await Promise.all([
      summaryRef ? fetchDoc(summaryRef.path).catch(() => null) : null,
      summaryRef ? loadSummarySections(summaryRef.path, requestId) : null,
      loadTopicPlace(quizTopic, requestId),
      studyTopicAvailable(quizTopic, requestId),
    ]);
    const pathLine = topicPlace || studyAvailable ? (
      <>
        {topicPlace && <TopicPathLine place={topicPlace} />}
        {studyAvailable && <p><Link href={`/study/${quizTopic}`} className={button.secondary}>단계로 공부하기</Link></p>}
      </>
    ) : null;
    // 절을 받았으면 정리 글의 원문은 싣지 않는다(절들의 markdown 을 이은 것과 같은 글 — 쪽에 두 번 실리지 않게) · 경로는 채팅 · B 창이 쓴다
    body = (
      <CsTopicView title={node.name}
                   pathLine={pathLine}
                   summary={summary ? { path: summary.path, markdown: summarySections ? "" : summary.markdown } : null}
                   sections={summary ? summarySections : null}
                   quiz={<QuizPanel topic={quizTopic} />}
                   practice={<PracticeList key="practice" topic={quizTopic} />}
                   chatDocPath={summary?.path ?? null} />
    );
    wide = true;
  } else if (node && node.is_subject) {
    const isChapter = node.docs.some((doc) => CHAPTER_KINDS.includes(doc.doc_kind));
    const contentDocs = node.docs.filter((doc) => doc.doc_kind !== "readme" && doc.doc_kind !== "index");
    if (!isChapter && contentDocs.length <= 1) {
      // 단일 문서 리프(post 1개 또는 README만) → 그 문서만 fetch (리더). post 우선, 없으면 README.
      // 경로 줄 · "다 읽음"(이 주제가 경로의 읽을 글일 때) — 글과 함께 기다린다
      const only = contentDocs[0] ?? node.docs.find((doc) => doc.doc_kind === "readme") ?? node.docs[0];
      if (only) {
        const [doc, topicPlace] = await Promise.all([fetchDoc(only.path).catch(() => null), loadTopicPlace(node.path, requestId)]);
        if (doc) singleDoc = { path: doc.path, markdown: doc.markdown || "" };
        singleDocPlace = topicPlace;
      }
    }
    if (!singleDoc) {
      // chapter · 다중 목록 · 빈/폴백 → 필요한 것만 fetch
      //  다중 목록은 node.docs 참조 + README intro만 쓰므로 content post 내용은 안 가져온다.
      const docsByKind = new Map<string, DocData | null>();
      await Promise.all(documentsToLoad(node).map(async (docRef) => {
        docsByKind.set(docRef.doc_kind, await fetchDoc(docRef.path).catch(() => null));
      }));
      for (const kind of CHAPTER_KINDS) if (!docsByKind.has(kind)) docsByKind.set(kind, null);
      const summary = docsByKind.get("summary");
      chatDocPath = summary?.path ?? docsByKind.get("readme")?.path ?? node.docs[0]?.path ?? null;
      body = <SubjectView node={node} docsByKind={docsByKind} extras={otherDocs(node)} />;
    }
  } else {
    if (isHistoryStudyDocPath(currentPath + ".md")) notFound();   // 변천사 편의 학습용 글(질문 · 정답 · 학습 글)의 직접 주소는 없는 글
    try {
      const doc = await fetchDoc(currentPath + ".md");
      singleDoc = { path: doc.path, markdown: doc.markdown || "" };   // 문서 직접 보기 → 리더
    } catch {
      notFound();
    }
  }

  if (singleDoc) {
    // 단일 문서 보기 = 분할 리더. 챗은 LayoutShell 소유 — 기본 문서는 이 문서, 분할 중에는 오른쪽 열 대신 맨 위 창 안의 채팅(PaneReader)
    // 변천사 편의 종류가 quiz(학습 경로가 적어 준 것 하나가 신호 — 칸이 없으면 세우지 않는다 · 학습 API 를 묻지 않는다)면
    // 경로 줄 · 글 끝에 "단계로 공부하기", 글 끝의 "다 읽음" 대신 "다음 편"
    const studyLinked = singleDocPlace?.statedKind === "quiz" && node !== null && isHistoryPost(node);
    let firstDocEnd: React.ReactNode = null;
    if (singleDocPlace?.kind === "reading") firstDocEnd = <ReadingMarkButton place={singleDocPlace} />;
    else if (singleDocPlace && studyLinked) firstDocEnd = <StudyTopicEnd place={singleDocPlace} />;
    body = (
      <PaneReader key={singleDoc.path} initialPath={singleDoc.path} initialMarkdown={singleDoc.markdown}
                  pathLine={singleDocPlace ? <TopicPathLine place={singleDocPlace} inPane studyLinked={studyLinked} /> : null}
                  firstDocEnd={firstDocEnd} />
    );
    chatDocPath = singleDoc.path;
    wide = true;
  }
  return <WikiView treeData={treeData} folder={folder} folderPath={folderPath} currentPath={currentPath} body={body}
                   chatDocPath={chatDocPath} wide={wide} />;
}
