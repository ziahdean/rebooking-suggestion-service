import type { SuggestionStatus } from "./service.ts";

export const STATUSES: SuggestionStatus[] = ["ready_to_confirm", "split_party_confirm", "no_option_found"];

/** The three statuses, spelled as in the acceptance criteria. */
export const Status = ({ value }: { value: SuggestionStatus }) => (
  <span className={`status ${value}`}>{value}</span>
);
