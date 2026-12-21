import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, problemMessage, type ProblemDetails } from "../../../api/client.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import type { components } from "../../../api/schema.d.ts";
import { projectsKeys } from "./projectsKeys.ts";

export type Question = components["schemas"]["Question"];
export type AskQuestion = components["schemas"]["AskQuestion"];

export class AskError extends Error {
  readonly status: number;
  // `session` BR-68: the problem's code, quota_near among the 409s.
  readonly code: string | null;
  constructor(status: number, message: string, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// projects FR-21: refreshed every 2 s while one of them runs.
export const QUESTIONS_REFRESH_MS = 2000;

export type Proposal = components["schemas"]["Proposal"];
export type ProposalKind = components["schemas"]["ProposalKind"];

// A refused settle, with the problem's code: the page says why in its own words (sessions-live FR-131).
export class SettleError extends Error {
  readonly code: string | null;
  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
  }
}

// What a list of questions is about: one file, all the specs, the whole project, or every question of the project (the
// researcher's panel, sessions-live FR-130) (`question` BR-01).
export type QuestionTarget = { path: string } | { kind: "specs" | "project" | "all" };

// sessions-live FR-231: « Lancer un dev » on a whole research, from its panel or its session; its project's questions and
// the sessions' list read again as a settle reads them.
export function useDevelopResearchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, launch }: { id: string; launch?: components["schemas"]["DevLaunch"] | undefined }) => {
      const { data, error } = await api.POST("/v1/questions/{id}/develop", { params: { path: { id } }, body: launch === undefined ? {} : { launch } });
      if (error !== undefined) throw new SettleError((error as Partial<ProblemDetails>).code ?? null, problemMessage(error));
      return data;
    },
    onSuccess: (question) => {
      // The research reads sent at once, in its project's questions and its session's list and detail, so that no second click comes before the
      // refetch (a 409).
      const sent = <T,>(s: T): T => (isResearchOf(s, question.id) ? { ...s, researchQuestion: { id: question.id, developedAt: question.developedAt } } : s);
      queryClient.setQueriesData({ queryKey: sessionsKeys.list() }, (data: unknown) => {
        if (typeof data !== "object" || data === null) return data;
        if ("sessions" in data && Array.isArray(data.sessions)) return { ...data, sessions: data.sessions.map(sent) };
        return sent(data);
      });
      queryClient.setQueriesData({ queryKey: projectsKeys.questionsOf(question.projectId) }, (data: Question[] | undefined) => data?.map((q) => (q.id === question.id ? question : q)));
      void queryClient.invalidateQueries({ queryKey: projectsKeys.questionsOf(question.projectId) });
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
    },
  });
}

const isResearchOf = (s: unknown, questionId: string): boolean =>
  typeof s === "object" && s !== null && "researchQuestion" in s && typeof s.researchQuestion === "object" && s.researchQuestion !== null && "id" in s.researchQuestion && s.researchQuestion.id === questionId;

// The questions on one target of the project, with the asking, the deleting and the settling of their proposals.
export function useQuestions(projectId: string | null, target: QuestionTarget) {
  const queryClient = useQueryClient();
  const path = "path" in target ? target.path : null;
  const kind = "kind" in target ? target.kind : null;
  const isSpecs = kind === "specs";
  const key = projectsKeys.questions(projectId ?? "", path ?? `:${kind ?? "project"}`);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const filter = path !== null ? { path } : kind === "specs" || kind === "all" ? { kind } : {};
      const { data, error } = await api.GET("/v1/projects/{id}/questions", { params: { path: { id: projectId ?? "" }, query: filter } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.questions;
    },
    enabled: projectId !== null,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.some((x) => x.state === "running" || x.state === "queued") ? QUESTIONS_REFRESH_MS : false),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const ask = useMutation({
    mutationFn: async (body: Omit<AskQuestion, "path" | "kind">) => {
      const { data, error, response } = await api.POST("/v1/projects/{id}/questions", {
        params: { path: { id: projectId ?? "" } },
        body: { ...body, path, ...(isSpecs ? { kind: "specs" as const } : {}) },
      });
      // The status says why in French (projects FR-22); the API's own words are English.
      if (error !== undefined) throw new AskError(response.status, problemMessage(error), error.code ?? null);
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await api.DELETE("/v1/questions/{id}", { params: { path: { id } } });
      if (error !== undefined) throw new Error(problemMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  // sessions-live FR-131: « Oui » or « Non »; every list of the project's questions and the agents' counts read again.
  const settle = useMutation({
    // `launch`: a « Développement »'s launch choices (`dev-agent` BR-12).
    mutationFn: async ({ id, index, isAccepted, launch }: { id: string; index: number; isAccepted: boolean; launch?: components["schemas"]["DevLaunch"] | undefined }) => {
      const { data, error } = await api.POST("/v1/questions/{id}/proposals/{index}", { params: { path: { id, index } }, body: { isAccepted, ...(launch === undefined ? {} : { launch }) } });
      if (error !== undefined) throw new SettleError((error as Partial<ProblemDetails>).code ?? null, problemMessage(error));
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: projectsKeys.questionsOf(projectId ?? "") });
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
    },
  });
  const develop = useDevelopResearchMutation();
  // Another target's panel starts with no error of the last one.
  const { reset: resetAsk } = ask;
  const { reset: resetRemove } = remove;
  useEffect(() => {
    resetAsk();
    resetRemove();
  }, [projectId, path, isSpecs, resetAsk, resetRemove]);
  return { query, ask, remove, settle, develop };
}
