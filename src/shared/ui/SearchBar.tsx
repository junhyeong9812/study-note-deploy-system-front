"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { renderMarked } from "@/features/search/lib/mark";

interface SuggestItem { path: string; title: string; doc_kind: string; snippet: string }

/** 폰 폭(<720)의 검색 칸은 좁다 — placeholder 를 두 글자로(접근 이름은 aria-label) */
const PHONE_WIDTH_QUERY = "(max-width: 719px)";

/** 폰 폭이면 true — 서버 렌더 · 첫 그림은 false(넓은 글자), 마운트 뒤 맞춘다(matchMedia 가 없는 곳은 넓은 폭으로) */
function usePhoneWidth(): boolean {
  const [phoneWidth, setPhoneWidth] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(PHONE_WIDTH_QUERY);
    const update = () => setPhoneWidth(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phoneWidth;
}

export default function SearchBar() {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SuggestItem[]>([]);
  const [active, setActive] = useState(-1);
  const router = useRouter();
  const phoneWidth = usePhoneWidth();
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {                                   // 입력 → 200ms 디바운스 → ES 자동완성
    if (debounce.current) clearTimeout(debounce.current);
    const trimmed = query.trim();
    if (!trimmed) { setItems([]); setActive(-1); return; }
    debounce.current = setTimeout(() => {
      fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`)
        .then((response) => response.json())
        .then((body) => { if (body.success) { setItems(body.data.items); setActive(-1); } })
        .catch(() => {});
    }, 200);
  }, [query]);

  const submitSearch = () => {
    if (!query.trim()) return;
    setItems([]);
    router.push(`/search?q=${encodeURIComponent(query.trim())}`);
  };
  const goItem = (item: SuggestItem) => {
    setItems([]); setQuery("");
    router.push(`/wiki/${item.path.replace(/\.md$/, "")}`);
  };

  return (
    <div style={{ flex: "1 1 440px", minWidth: 0, maxWidth: 440, position: "relative" }}>
      {/* minWidth 0: 좁은 헤더에서 검색창이 줄어들게 (flex 기본 min-width:auto 해제) */}
      <form onSubmit={(event) => {
        event.preventDefault();
        if (active >= 0 && items[active]) goItem(items[active]);
        else submitSearch();
      }}>
        {/* 돋보기는 왼쪽에 보인다 — DOM 과 Tab 의 차례는 입력이 먼저(쓰고 나서 누른다) */}
        <div style={{ display: "flex", flexDirection: "row-reverse", alignItems: "center", height: 34,
                      border: "1px solid var(--edge)", borderRadius: "var(--radius-sm)",
                      background: "var(--bg)" }}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onBlur={() => setTimeout(() => setItems([]), 150)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (event.key === "ArrowUp") { event.preventDefault(); setActive((a) => Math.max(a - 1, -1)); }
              if (event.key === "Escape") setItems([]);
            }}
            placeholder={phoneWidth ? "검색" : "노트 검색"}
            aria-label="노트 검색"
            style={{ flex: 1, height: "100%", padding: "0 0.75rem 0 0", border: "none", outline: "none",
                     background: "transparent", color: "var(--fg)", fontSize: "var(--text-sm)" }}
          />
          <button type="button" onClick={submitSearch} aria-label="검색"
            style={{ display: "grid", placeItems: "center", flex: "none", width: 36, height: "100%",
                     border: "none", background: "transparent", cursor: "pointer", color: "var(--muted)" }}>
            <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.6" /><path d="m10.5 10.5 4 4" /></svg>
          </button>
        </div>
      </form>
      {items.length > 0 && (
        <ul style={{ listStyle: "none", position: "absolute", top: "112%", left: 0, right: 0,
                     background: "var(--bg)", border: "1px solid var(--edge)", borderRadius: "var(--radius-sm)",
                     zIndex: 30, overflow: "hidden" }}>
          {items.map((item, index) => (
            <li key={item.path} style={{ borderTop: index ? "1px solid var(--line)" : "none" }}>
              <button onMouseDown={() => goItem(item)}
                style={{ display: "block", width: "100%", padding: "0.55rem 0.9rem",
                         border: "none", cursor: "pointer", textAlign: "left",
                         background: index === active ? "var(--band)" : "transparent",
                         boxShadow: index === active ? "inset 3px 0 0 var(--fg)" : "none",
                         // 강제 색 모드는 바탕과 그림자를 지운다 — 투명한 테두리는 그 모드에서만 보인다
                         outline: index === active ? "2px solid transparent" : undefined, outlineOffset: -2,
                         color: "var(--fg)" }}>
                <div style={{ fontSize: "0.88rem", fontWeight: 600, marginBottom: 2 }}>
                  {renderMarked(item.title)}
                  <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: "0.72rem",
                                 marginLeft: 8 }}>{item.path}</span>
                </div>
                {item.snippet && (
                  <div style={{ fontSize: "0.8rem", color: "var(--muted)",
                                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {renderMarked(item.snippet)}
                  </div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
