"use client";
import { createContext, useContext, type ReactNode } from "react";

export type LayoutApi = {
  treeOpen: boolean;
  chatOpen: boolean;
  chatAvailable: boolean;          // 챗을 붙일 문서가 있는 페이지인가(분할 중에는 아니다 — 챗이 창 안에 있다)
  drawerOpen: boolean;             // 좁은 화면에서 드로어가 열려 있나(ESC는 드로어 우선)
  compact?: boolean;               // 좁은 화면(<1200)인가 — 서버 · 첫 하이드레이션은 아니다(마운트 뒤 맞춘다)
  /** 큰 화면의 트리 칸 아래에 그릴 것(주제 화면의 목차) — 치우려면 null. 좁은 화면에서는 그리지 않는다 */
  showInTreeFoot?: (content: ReactNode) => void;
  treeFootShown?: boolean;         // 그 자리에 무엇이 서 있나 — 트리의 칸이 그만큼 낮다
  toggleTree: () => void;
  toggleChat: () => void;
  /** 분할 리더가 오른쪽(top) pane 문서와 분할 여부를 보고 — 챗이 그 문서를 따라간다 */
  reportPane: (docPath: string | null, split: boolean) => void;
};

export const LayoutContext = createContext<LayoutApi | null>(null);

/** Shell 밖(검색 페이지 등)에선 null — 소비자는 null이면 아무것도 안 그린다 */
export function useLayout(): LayoutApi | null {
  return useContext(LayoutContext);
}
