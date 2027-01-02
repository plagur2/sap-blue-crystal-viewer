/**
 * Live GitHub Repository Connector.
 * Connects to ANY public (or token-authenticated private) GitHub repo following
 * abapGit / VS Code ADT conventions and builds the full ABAP/SE11/SEGW model.
 */
import { buildModelFromFileMap } from "./abap-parser.js";

const SUPPORTED_EXT_RX =
  /(\.(clas\.abap|clas\.xml|clas\.locals_def\.abap|clas\.locals_imp\.abap|clas\.testclasses\.abap|intf\.abap|intf\.xml|prog\.abap|prog\.xml|fugr\.xml|fugr\.[^/]+\.abap|msag\.xml|enhs\.xml|enho\.xml|doma\.xml|dtel\.xml|tabl\.xml|ttyp\.xml|tabl\.asdbtab|stru\.asstruc|ddls\.asddls|bdef\.asbdef)|(^|\/)(sandbox\/hana-seed\.json|\.sap-sandbox\.json))$/i;

export async function loadGitHubRepo({
  owner,
  repo,
  branch = "main",
  token = "",
  onProgress = null,
}) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  onProgress?.(`Fetching repository tree for ${owner}/${repo}@${branch}...`);
  const treeUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
  const treeRes = await fetch(treeUrl, { headers, cache: "no-store" });

  if (!treeRes.ok) {
    if (treeRes.status === 404) {
      throw new Error(
        `Repository "${owner}/${repo}" (branch "${branch}") not found or private (supply a GitHub token if private).`,
      );
    }
    if (treeRes.status === 403) {
      throw new Error(
        `GitHub API rate limit or access denied (HTTP 403). Add a personal access token in Connect Repo for 5,000 req/hr.`,
      );
    }
    throw new Error(`GitHub API returned HTTP ${treeRes.status}.`);
  }

  const treeData = await treeRes.json();
  const commitSha = (treeData.sha || "").slice(0, 7);

  const blobs = (treeData.tree || []).filter(
    (item) => item.type === "blob" && SUPPORTED_EXT_RX.test(item.path),
  );

  if (!blobs.length) {
    throw new Error(
      `No compatible ABAP/ADT/abapGit files (*.clas.abap, *.intf.abap, *.doma.xml, *.tabl.xml, etc.) found in ${owner}/${repo}@${branch}.`,
    );
  }

  const fileMap = {};
  const BATCH = 14;
  const bust = Date.now();
  let loaded = 0;

  for (let i = 0; i < blobs.length; i += BATCH) {
    const slice = blobs.slice(i, i + BATCH);
    await Promise.all(
      slice.map(async (item) => {
        if (token) {
          // Authenticated raw download via Contents API (supports private repos)
          const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${item.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`;
          const r = await fetch(url, {
            headers: {
              Accept: "application/vnd.github.raw+json",
              Authorization: `Bearer ${token}`,
            },
            cache: "no-store",
          });
          if (r.ok) fileMap[item.path] = await r.text();
        } else {
          const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${item.path}?t=${bust}`;
          const r = await fetch(rawUrl, { cache: "no-store" });
          if (r.ok) fileMap[item.path] = await r.text();
        }
        loaded++;
      }),
    );
    onProgress?.(
      `Loaded ${loaded}/${blobs.length} ABAP & SE11 files from ${owner}/${repo}@${branch}...`,
    );
  }

  const model = buildModelFromFileMap(fileMap);
  return {
    model,
    meta: {
      owner,
      repo,
      branch,
      commitSha,
      fileCount: Object.keys(fileMap).length,
      loadedAt: new Date().toLocaleTimeString(),
    },
  };
}

/**
 * Fetches all GitHub repositories for a user (or authenticated account when token is provided)
 * to populate the SAP GUI 800 repository dropdown switcher.
 */
export async function fetchUserGitHubRepos({
  username = "plagur2",
  token = "",
} = {}) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const url = token
    ? "https://api.github.com/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator"
    : `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`;
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok)
    throw new Error(`GitHub repos fetch failed (HTTP ${res.status})`);
  const data = await res.json();
  return (Array.isArray(data) ? data : []).map((r) => ({
    fullName: r.full_name,
    owner: r.owner?.login || username,
    repo: r.name,
    defaultBranch: r.default_branch || "main",
    description: r.description || "",
    isPrivate: Boolean(r.private),
  }));
}
