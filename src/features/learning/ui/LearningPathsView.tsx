import Link from "next/link";
import Header from "@/shared/ui/Header";
import {
  startingLink, type LearningGroup, type LearningPathSummary, type LearningPathsData, type LearningProgress,
} from "@/features/learning/lib/learningPaths";
import RoadmapAgentPanel, { type RoadmapProgressSummary } from "./RoadmapAgentPanel";
import styles from "./LearningPath.module.css";

/** 진행 막대 — 끝낸 수 / 전체 수. 접근 이름 "<경로 이름> 진행" */
export function ProgressBar({ name, completed, total }: { name: string; completed: number; total: number }) {
  const percent = total > 0 ? Math.min(100, (completed / total) * 100) : 0;
  return (
    <div role="progressbar" aria-label={`${name} 진행`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}
         aria-valuetext={`${total} 가운데 ${completed}`} className={styles.bar}>
      <div className={styles.barFill} style={{ width: `${percent}%` }} />
    </div>
  );
}

/** 경로를 불러오지 못함 — 조회 실패와 꼴이 틀린 답 */
export function LoadFailedNotice() {
  return <p role="status" className={styles.quiet}>학습 경로를 불러오지 못했습니다.</p>;
}

/** 진행 기록의 안내 — 읽지 못함(unavailable) · 기록 없음(none). 기록이 있으면 없다 */
export function ProgressNotice({ progress }: { progress: LearningProgress }) {
  if (progress === "unavailable") return <p role="status" className={styles.notice}>진행 기록을 읽지 못했습니다 — 경로만 보입니다.</p>;
  if (progress === "none") return <p role="status" className={styles.notice}>퀴즈에 답하면 여기에 진행이 쌓입니다.</p>;
  return null;
}

/** 경로 카드 — 제목의 단계는 묶음의 제목(h3)이 있으면 h4, 없으면 h3 */
function PathCard({ path, headingLevel }: { path: LearningPathSummary; headingLevel: 3 | 4 }) {
  const Heading = headingLevel === 4 ? "h4" : "h3";
  return (
    <li className={styles.card}>
      <Heading className={styles.cardTitle}><Link href={`/learn/${path.id}`}>{path.name}</Link></Heading>
      <ProgressBar name={path.name} completed={path.topics_completed} total={path.topics_total} />
      <p className={styles.count}>{`${path.topics_total} 가운데 ${path.topics_completed}`}</p>
      {path.next_topic
        ? <Link href={`/wiki/${path.next_topic.topic}`} className={styles.next}>{`다음: ${path.next_topic.name}`}</Link>
        : <p className={styles.done}>모두 끝냄</p>}
    </li>
  );
}

/** 갈래의 제목 — 모르는 갈래는 그 이름 그대로 */
const SECTION_TITLES: Record<string, string> = { cs: "CS 커리큘럼", history: "변천사", playground: "Playground", languages: "언어" };

/** 묶음의 몸 — 도구 트랙의 문구(cs 갈래의 병행 묶음 — Part 0 — 에만)와 경로 카드 */
function GroupBody({ group, section, cardHeadingLevel }: { group: LearningGroup; section: string; cardHeadingLevel: 3 | 4 }) {
  return (
    <>
      {group.parallel && section === "cs" && <p className={styles.groupHint}>필요할 때 당겨 읽는 도구 트랙</p>}
      <ul className={styles.cards}>
        {group.paths.map((path) => <PathCard key={path.id} path={path} headingLevel={cardHeadingLevel} />)}
      </ul>
    </>
  );
}

/** 묶음(Part) — 제목과 몸 */
function GroupSection({ group, section }: { group: LearningGroup; section: string }) {
  const headingId = `learning-group-${group.id}`;
  return (
    <section aria-labelledby={headingId} className={styles.group}>
      <h3 id={headingId} className={styles.groupTitle}>{group.title}</h3>
      <GroupBody group={group} section={section} cardHeadingLevel={4} />
    </section>
  );
}

/** 갈래(cs · history · playground · languages) — 제목 아래 그 갈래의 묶음. 묶음이 하나이고 제목이 갈래의 제목과 같으면 묶음의 제목은 다시 그리지 않는다 */
function SectionBlock({ section, groups }: { section: string; groups: LearningGroup[] }) {
  const headingId = `learning-section-${section}`;
  const title = SECTION_TITLES[section] ?? section;
  const onlyGroup = groups.length === 1 && groups[0].title === title ? groups[0] : null;
  return (
    <section aria-labelledby={headingId} className={styles.section}>
      <h2 id={headingId} className={styles.sectionTitle}>{title}</h2>
      {onlyGroup
        ? <GroupBody group={onlyGroup} section={section} cardHeadingLevel={3} />
        : groups.map((group) => <GroupSection key={group.id} group={group} section={section} />)}
    </section>
  );
}

/** 답의 묶음 차례대로 갈래를 나눈다 — 처음 나온 차례가 갈래의 차례 · `section` 이 없는 묶음(옛 backend)은 cs */
function groupsBySection(groups: LearningGroup[]): { section: string; groups: LearningGroup[] }[] {
  const sections = new Map<string, LearningGroup[]>();
  for (const group of groups) {
    const section = group.section ?? "cs";
    sections.set(section, [...(sections.get(section) ?? []), group]);
  }
  return [...sections].map(([section, sectionGroups]) => ({ section, groups: sectionGroups }));
}

/** 로드맵 칸의 진행 한 줄 — 답의 요약에서 센다(`topics_started` 는 끝낸 것도 세므로 뺀다). 기록이 없거나 읽지 못했으면 null */
function progressSummary(data: LearningPathsData): RoadmapProgressSummary | null {
  if (data.progress !== "loaded") return null;
  const paths = data.groups.flatMap((group) => group.paths);
  const completed = paths.reduce((sum, path) => sum + path.topics_completed, 0);
  const started = paths.reduce((sum, path) => sum + path.topics_started, 0);
  const current = paths.find((path) => path.id === data.resume?.path_id);
  return {
    completed, inProgress: Math.max(0, started - completed),
    currentPath: current ? { name: current.name, completed: current.topics_completed, total: current.topics_total } : null,
  };
}

/** 처음 시작할 경로 — 병행 묶음(도구 트랙)이 아닌 첫 묶음의 첫 경로 */
function firstPathOf(data: LearningPathsData): { id: string; name: string } | null {
  const path = data.groups.find((group) => !group.parallel && group.paths.length > 0)?.paths[0];
  return path ? { id: path.id, name: path.name } : null;
}

/** `/learn` — 맨 위 이어서 공부(기록이 없으면 처음부터 시작) · 진행의 안내 · 로드맵에게 묻기(켜졌을 때만) · 갈래마다 묶음(Part)과 경로의 카드. `data` 가 null 이면 불러오지 못한 것 */
export default function LearningPathsView({ data }: { data: LearningPathsData | null }) {
  // 기록을 읽지 못했으면(unavailable) 어디서 이어 갈지 모른다 — 시작 링크를 내지 않는다(startingLink 가 null)
  const start = data ? startingLink(data) : null;
  return (
    <div>
      <Header />
      <main className={styles.page}>
        <h1 className={styles.title}>로드맵</h1>
        {data === null ? (
          <LoadFailedNotice />
        ) : (
          <>
            {start && (
              <p><Link href={`/wiki/${start.topic.topic}`} className={styles.start}>{start.text}</Link></p>
            )}
            <ProgressNotice progress={data.progress} />
            <RoadmapAgentPanel progress={progressSummary(data)} firstPath={firstPathOf(data)} />
            {groupsBySection(data.groups).map(({ section, groups }) => (
              <SectionBlock key={section} section={section} groups={groups} />
            ))}
          </>
        )}
      </main>
    </div>
  );
}
