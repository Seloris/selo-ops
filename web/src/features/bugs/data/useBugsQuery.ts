import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { bugsKeys } from "./bugsKeys.ts";

// bugs FR-01, FR-07: a failed call keeps the problem's code, which the page words, and its detail (`bugs_unreadable`
// names the folder), the message never shown.
export class BugsFailure extends Error {
  readonly code: string | null;
  readonly detail: string | null;

  constructor(code: string | null, detail: string | null, message: string) {
    super(message);
    this.code = code;
    this.detail = detail;
    this.name = "BugsFailure";
  }
}

// bugs FR-01, app FR-23, sessions-live FR-100: the list read again every 5 s, by the page, the tab's badge and the
// monitor's chip alike; a failed refresh keeps the last one read.
export function useBugsQuery() {
  return useQuery({
    queryKey: bugsKeys.list(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/bugs");
      if (error !== undefined) throw new BugsFailure(error.code ?? null, error.detail ?? null, problemMessage(error));
      return data;
    },
    refetchInterval: 5_000,
  });
}
