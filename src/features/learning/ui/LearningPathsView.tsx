import Link from "next/link";
import Header from "@/shared/ui/Header";
import {
  SECTION_TITLES, startingLink, type LearningGroup, type LearningPathSummary, type LearningPathsData, type LearningProgress,
} from "@/features/learning/lib/learningPaths";
import button from "@/shared/ui/button.module.css";
import NumberCell from "@/shared/ui/NumberCell";
import row from "@/shared/ui/taskRow.module.css";
import { nameWithoutNumber } from "@/features/learning/lib/topicCell";
import PathMeter from "./PathMeter";
import RoadmapAgentPanel, { type RoadmapProgressSummary } from "./RoadmapAgentPanel";
import styles from "./LearningPath.module.css";

/** 진행 막대 — 머리띠와 같은 칸 막대(끝낸 수만큼 왼쪽부터). 접근 이름 "<경로 이름> 진행" */
export function ProgressBar({ name, completed, total }: { name: string; completed: number; total: number }) {
  return (
    <div role="progressbar" aria-label={`${name} 진행`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}
         aria-valuetext={`${total} 가운데 ${completed}`} className={styles.bar}>
      <PathMeter completed={completed} total={total} wide />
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

/** 경로 한 줄 — 이름 · 칸 막대 · 수, 그 아래 다음 주제. 제목의 단계는 묶음의 제목(h3)이 있으면 h4, 없으면 h3. `current` = 지금 공부하는 경로.
 *  경로가 많아 링크는 미리 받지 않는다(열 때 요청이 몰려 앞단의 요청 제한에 걸리지 않게) */
function PathRow({ path, headingLevel, current }: { path: LearningPathSummary; headingLevel: 3 | 4; current: boolean }) {
  const Heading = headingLevel === 4 ? "h4" : "h3";
  return (
    <li className={styles.pathRow} data-current={current ? "" : undefined}>
      <Heading className={styles.pathName}><Link href={`/learn/${path.id}`} prefetch={false}>{path.name}</Link></Heading>
      <ProgressBar name={path.name} completed={path.topics_completed} total={path.topics_total} />
      <p className={styles.count}>{`${path.topics_total} 가운데 ${path.topics_completed}`}</p>
      <p className={styles.nextLine}>
        {current && <span className={styles.nowPath}><NumberCell state="now" />지금 경로</span>}
        {path.next_topic
          ? <Link href={`/wiki/${path.next_topic.topic}`} prefetch={false} className={styles.next}>{`다음: ${path.next_topic.name}`}</Link>
          : <span className={styles.done}>모두 끝냄</span>}
      </p>
    </li>
  );
}

/** 묶음의 몸 — 도구 트랙의 문구(cs 갈래의 병행 묶음 — Part 0 — 에만)와 경로의 줄 */
function GroupBody({ group, section, pathHeadingLevel, currentPathId }: {
  group: LearningGroup; section: string; pathHeadingLevel: 3 | 4; currentPathId: string | null;
}) {
  return (
    <>
      {group.parallel && section === "cs" && <p className={styles.groupHint}>필요할 때 당겨 읽는 도구 트랙</p>}
      <ul className={styles.paths}>
        {group.paths.map((path) => <PathRow key={path.id} path={path} headingLevel={pathHeadingLevel} current={path.id === currentPathId} />)}
      </ul>
    </>
  );
}

/** 묶음(Part) — 제목과 몸 */
function GroupSection({ group, section, currentPathId }: { group: LearningGroup; section: string; currentPathId: string | null }) {
  const headingId = `learning-group-${group.id}`;
  return (
    <section aria-labelledby={headingId} className={styles.group}>
      <h3 id={headingId} className={styles.groupTitle}>{group.title}</h3>
      <GroupBody group={group} section={section} pathHeadingLevel={4} currentPathId={currentPathId} />
    </section>
  );
}

/** 갈래(cs · history · playground · languages) — 제목 아래 그 갈래의 묶음. 묶음이 하나이고 제목이 갈래의 제목과 같으면 묶음의 제목은 다시 그리지 않는다 */
function SectionBlock({ section, groups, currentPathId }: { section: string; groups: LearningGroup[]; currentPathId: string | null }) {
  const headingId = `learning-section-${section}`;
  const title = SECTION_TITLES[section] ?? section;
  const onlyGroup = groups.length === 1 && groups[0].title === title ? groups[0] : null;
  return (
    <section aria-labelledby={headingId} className={styles.section}>
      <h2 id={headingId} className={styles.sectionTitle}>{title}</h2>
      {onlyGroup
        ? <div className={styles.onlyGroup}><GroupBody group={onlyGroup} section={section} pathHeadingLevel={3} currentPathId={currentPathId} /></div>
        : (
          <div className={styles.groups}>
            {groups.map((group) => <GroupSection key={group.id} group={group} section={section} currentPathId={currentPathId} />)}
          </div>
        )}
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

/** 이어서(기록이 없으면 처음부터) 공부할 주제 한 줄 */
function StartRow({ data }: { data: LearningPathsData }) {
  // 기록을 읽지 못했으면(unavailable) 어디서 이어 갈지 모른다 — 시작 링크를 내지 않는다(startingLink 가 null)
  const start = startingLink(data);
  if (start === null) return null;
  const path = data.groups.flatMap((group) => group.paths).find((candidate) => candidate.id === start.pathId);
  const action = data.progress === "none" ? "처음부터 시작" : "이어서 공부";
  return (
    <div className={row.row}>
      <p className={`${row.label} ${styles.startLabel}`}>{action}</p>
      <div>
        <p className={row.title}>{nameWithoutNumber(start.topic.name)}</p>
        <p className={row.detail}>
          <span>{start.topic.topic}</span>{" "}
          {path && <span>{`${path.name} 경로 (전체 ${path.topics_total})`}</span>}
        </p>
      </div>
      <Link href={`/wiki/${start.topic.topic}`} prefetch={false} aria-label={start.text} className={`${button.primary} ${row.action}`}>{action}</Link>
    </div>
  );
}

/** `/learn` — 맨 위에 이어서 공부(기록이 없으면 처음부터 시작)와 진행의 안내, 그 오른쪽에 로드맵에게 묻기(켜졌을 때만) · 아래에 갈래마다 묶음(Part)과 경로의 줄.
 *  `data` 가 null 이면 불러오지 못한 것 */
export default function LearningPathsView({ data }: { data: LearningPathsData | null }) {
  const currentPathId = data?.progress === "loaded" ? data.resume?.path_id ?? null : null;
  return (
    <div>
      <Header />
      <main>
        <div className={styles.top}>
          <div className={styles.tasks}>
            <h1 className={styles.title}>로드맵</h1>
            {data === null ? <LoadFailedNotice /> : <><StartRow data={data} /><ProgressNotice progress={data.progress} /></>}
          </div>
          {/* 칸은 마운트 뒤에 선다 — 자리를 미리 두어 아래와 옆이 밀리지 않게 */}
          {data && <div className={styles.side}><RoadmapAgentPanel progress={progressSummary(data)} firstPath={firstPathOf(data)} /></div>}
        </div>
        {data && (
          <div className={styles.page}>
            {groupsBySection(data.groups).map(({ section, groups }) => (
              <SectionBlock key={section} section={section} groups={groups} currentPathId={currentPathId} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
