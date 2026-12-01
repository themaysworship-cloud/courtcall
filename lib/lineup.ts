import { COURT_SIZE } from "./config";

/** First come, first served: the first players in line fill full courts. */
export function onFullCourt(idsInOrder: string[], courtSize = COURT_SIZE): string[] {
  return idsInOrder.slice(0, Math.floor(idsInOrder.length / courtSize) * courtSize);
}
