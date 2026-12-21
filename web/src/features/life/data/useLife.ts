import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage, type ProblemDetails } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";

type AreaBody = { name: string; color: components["schemas"]["LifeArea"]["color"] };
type ProjectBody = { areaId: number; name: string; description: string; dueDate: string | null };
type Filing = components["schemas"]["LifeFiling"];
export type TodoBody = { title: string; filing: Filing; dueDate: string | null; reminderTime: string | null; repeat: components["schemas"]["LifeTodo"]["repeat"] };
type FavouriteBody = { label: string; url: string; filing: Filing };
type Note = components["schemas"]["Note"];
type NoteSave ={ version: string; title?: string; text?: string; filing?: Filing };

export const lifeKeys = {
  all: ["life"] as const,
  life: () => [...lifeKeys.all, "life"] as const,
  notes: () => [...lifeKeys.all, "notes"] as const,
  notesList: (q: string) => [...lifeKeys.notes(), "list", q] as const,
  note: (path: string) => [...lifeKeys.notes(), "one", path] as const,
};

// A refused write: the problem's code (`name_taken`, `note_changed`…), which the page words in French.
export class LifeError extends Error {
  readonly code: string | null;
  readonly status: number;
  constructor(problem: unknown, status: number) {
    super(problemMessage(problem));
    this.code = (problem as Partial<ProblemDetails> | undefined)?.code ?? null;
    this.status = status;
  }
}

async function run<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok) throw new LifeError(error, response.status);
  return data as T;
}

// `app` FR-38, FR-39: LifeOS' data and counts, read every 30 s and on every write; the shell reads it for its switch.
export function useLifeQuery() {
  return useQuery({
    queryKey: lifeKeys.life(),
    queryFn: () => run(api.GET("/v1/life")),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
}

// Every write reads LifeOS again; one that moves folders or notes (an Area, a project, a note) reads the notes again too.
// Not awaited: a page that moves on a success (a renamed note) never waits for its old address to be read again.
function useWrite<A, R>(fn: (arg: A) => Promise<R>, touchesNotes = false, isNote = false) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // A note written: its page shows it at once under its path.
    onSuccess: (data) => {
      if (isNote) queryClient.setQueryData(lifeKeys.note((data as Note).path), data);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: lifeKeys.life() });
      if (touchesNotes) void queryClient.invalidateQueries({ queryKey: lifeKeys.notes() });
    },
  });
}

export const useSaveAreaMutation = () =>
  useWrite(({ id, body }: { id: number | null; body: AreaBody }) => (id === null ? run(api.POST("/v1/life/areas", { body })) : run(api.PUT("/v1/life/areas/{id}", { params: { path: { id } }, body }))), true);
export const useDeleteAreaMutation = () => useWrite((id: number) => run(api.DELETE("/v1/life/areas/{id}", { params: { path: { id } } })), true);

export const useSaveProjectMutation = () =>
  useWrite(({ id, body }: { id: number | null; body: ProjectBody }) => (id === null ? run(api.POST("/v1/life/projects", { body })) : run(api.PUT("/v1/life/projects/{id}", { params: { path: { id } }, body }))), true);
export const useDeleteProjectMutation = () => useWrite((id: number) => run(api.DELETE("/v1/life/projects/{id}", { params: { path: { id } } })), true);

// `life` BR-09: a project's « Bloc-notes » saved. The cache takes the text at once, a read in flight cancelled, so that
// the page left and opened again before the save ends shows it; LifeOS is read again once it settles. `isLeaving`:
// sent as the page closes, kept alive by the browser; nothing awaited before the call, so that it leaves in time.
export function useSaveScratchpadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text, isLeaving }: { id: number; text: string; isLeaving: boolean }) =>
      run(api.PUT("/v1/life/projects/{id}/scratchpad", { params: { path: { id } }, body: { text }, keepalive: isLeaving })),
    onMutate: ({ id, text }) => {
      void queryClient.cancelQueries({ queryKey: lifeKeys.life() });
      queryClient.setQueryData<components["schemas"]["Life"]>(lifeKeys.life(), (life) => life && { ...life, projects: life.projects.map((p) => (p.id === id ? { ...p, scratchpad: text } : p)) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: lifeKeys.life() }),
  });
}

export const useSaveTodoMutation = () =>
  useWrite(({ id, body }: { id: number | null; body: TodoBody }) => (id === null ? run(api.POST("/v1/life/todos", { body })) : run(api.PUT("/v1/life/todos/{id}", { params: { path: { id } }, body }))));
// `fromDueDate`: the due date seen, so that a repeated to-do checked twice moves once (`life` BR-02).
export const useCheckTodoMutation = () =>
  useWrite(({ id, isDone, fromDueDate }: { id: number; isDone: boolean; fromDueDate: string | null }) => run(api.POST("/v1/life/todos/{id}/check", { params: { path: { id } }, body: { isDone, fromDueDate } })));
export const useDeleteTodoMutation = () => useWrite((id: number) => run(api.DELETE("/v1/life/todos/{id}", { params: { path: { id } } })));
export const useClearDoneMutation = () => useWrite(() => run(api.POST("/v1/life/todos/clear-done")));

export const useSaveFavouriteMutation = () =>
  useWrite(({ id, body }: { id: number | null; body: FavouriteBody }) => (id === null ? run(api.POST("/v1/life/favourites", { body })) : run(api.PUT("/v1/life/favourites/{id}", { params: { path: { id } }, body }))));
export const useDeleteFavouriteMutation = () => useWrite((id: number) => run(api.DELETE("/v1/life/favourites/{id}", { params: { path: { id } } })));

export const useSetVaultMutation = () => useWrite((path: string) => run(api.PUT("/v1/life/vault", { body: { path } })), true);

// `life-notes` FR-01: the vault's notes, read only once a vault is set.
export function useNotesQuery(q: string, isEnabled: boolean) {
  return useQuery({
    queryKey: lifeKeys.notesList(q),
    queryFn: async () => (await run(api.GET("/v1/life/notes", { params: { query: q === "" ? {} : { q } } }))).notes,
    enabled: isEnabled,
    placeholderData: keepPreviousData,
  });
}

// `life-note` FR-01: one note, read again when the window regains the focus (an edit made in Obsidian shows).
export function useNoteQuery(path: string) {
  return useQuery({
    queryKey: lifeKeys.note(path),
    queryFn: () => run(api.GET("/v1/life/notes/one", { params: { query: { path } } })),
    retry: (count, error) => !(error instanceof LifeError && error.status === 404) && count < 2,
  });
}

export const useCreateNoteMutation = () => useWrite((body: { title: string; filing: Filing; besidePath?: string }) => run(api.POST("/v1/life/notes", { body })), true, true);
export const useSaveNoteMutation = () => useWrite(({ path, body }: { path: string; body: NoteSave }) => run(api.PUT("/v1/life/notes/one", { params: { query: { path } }, body })), true, true);
export const useDeleteNoteMutation = () => useWrite((path: string) => run(api.DELETE("/v1/life/notes/one", { params: { query: { path } } })), true);
