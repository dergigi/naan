// An nsite gateway only needs to serve the index and its assets.
const nsite = import.meta.env.MODE === "nsite";
export const archiveLink = (id, suffix = "") =>
  (nsite ? "#" : "") + "/archive/" + id + suffix;
export const readerPath = () =>
  nsite ? location.hash.slice(1) : location.pathname;
export const homeLink = () =>
  nsite ? location.pathname + location.search : "/";
