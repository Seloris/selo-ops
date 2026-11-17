export const bugsKeys = {
  all: ["bugs"] as const,
  list: () => [...bugsKeys.all, "list"] as const,
};
