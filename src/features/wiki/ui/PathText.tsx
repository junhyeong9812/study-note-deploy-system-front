import { Fragment } from "react";

/** 글의 경로 — 줄이 모자라면 낱말 가운데보다 `/` 뒤에서 먼저 바꾼다 */
export default function PathText({ path }: { path: string }) {
  return path.split("/").map((segment, index) => (
    <Fragment key={index}>{index > 0 && <>/<wbr /></>}{segment}</Fragment>
  ));
}
