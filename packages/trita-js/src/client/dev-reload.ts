// Only in dev. Client components get Fast Refresh through the client entry.
if (import.meta.hot) {
  import.meta.hot.on("rsc:update", () => location.reload());
}
export {};
