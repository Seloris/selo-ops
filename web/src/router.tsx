import { createBrowserRouter, redirect } from "react-router";
import { AppLayout } from "./features/app/pages/AppLayout.tsx";
import { PageError } from "./features/app/pages/PageError.tsx";

// One lazy route per feature page, all under the shared header (app FR-03). app FR-01: the home address opens Sessions live.
export const router = createBrowserRouter([
  {
    Component: AppLayout,
    ErrorBoundary: PageError,
    children: [
      // app FR-46: a page that fails leaves the header in place.
      {
        ErrorBoundary: PageError,
        children: [
          {
            index: true,
            lazy: async () => ({ Component: (await import("./features/sessions/pages/SessionsLivePage.tsx")).SessionsLivePage }),
          },
          // app FR-38, apps FR-01: the Apps space, one page.
          {
            path: "apps",
            lazy: async () => ({ Component: (await import("./features/apps/pages/AppsPage.tsx")).AppsPage }),
          },
          {
            path: "projects",
            lazy: async () => ({ Component: (await import("./features/projects/pages/ProjectsPage.tsx")).ProjectsPage }),
          },
          {
            path: "servers",
            lazy: async () => ({ Component: (await import("./features/servers/pages/ServersPage.tsx")).ServersPage }),
          },
          {
            path: "deliveries",
            lazy: async () => ({ Component: (await import("./features/deliveries/pages/DeliveriesPage.tsx")).DeliveriesPage }),
          },
          {
            path: "stats",
            lazy: async () => ({ Component: (await import("./features/stats/pages/StatsPage.tsx")).StatsPage }),
          },
          // app FR-01: the former bugs page's address opens Sessions live.
          { path: "bugs", loader: () => redirect("/") },
          {
            path: "help",
            lazy: async () => ({ Component: (await import("./features/help/pages/HelpPage.tsx")).HelpPage }),
          },
          // app FR-38, FR-39: the LifeOS space, its pages under its side column; a note's id is its vault path, encoded.
          {
            path: "life",
            lazy: async () => ({ Component: (await import("./features/life/pages/LifeLayout.tsx")).LifeLayout }),
            children: [
              { index: true, lazy: async () => ({ Component: (await import("./features/life/pages/LifeTodayPage.tsx")).LifeTodayPage }) },
              { path: "todo", lazy: async () => ({ Component: (await import("./features/life/pages/LifeTodoPage.tsx")).LifeTodoPage }) },
              { path: "notes", lazy: async () => ({ Component: (await import("./features/life/pages/LifeNotesPage.tsx")).LifeNotesPage }) },
              { path: "notes/:id", lazy: async () => ({ Component: (await import("./features/life/pages/LifeNotePage.tsx")).LifeNotePage }) },
              { path: "areas/:id", lazy: async () => ({ Component: (await import("./features/life/pages/LifeAreaPage.tsx")).LifeAreaPage }) },
              { path: "projects/:id", lazy: async () => ({ Component: (await import("./features/life/pages/LifeProjectPage.tsx")).LifeProjectPage }) },
            ],
          },
        ],
      },
    ],
  },
]);
