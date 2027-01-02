/**
 * In-Browser ABAP Draft Manager & Live GitHub Sync (Commit / Branch / Pull Request).
 * Keeps unsaved edits in localStorage per `owner/repo@branch`, splices method edits
 * cleanly back into `.clas.abap` files, computes diffs against GitHub HEAD, and
 * pushes dirty files via the GitHub Git Data REST API.
 */

export function draftStorageKey(owner, repo, branch) {
  return `sap_bc_drafts_v1::${owner}/${repo}@${branch}`;
}

export function loadDrafts(owner, repo, branch) {
  if (typeof localStorage === "undefined") return {};
  try {
    return (
      JSON.parse(
        localStorage.getItem(draftStorageKey(owner, repo, branch)) || "{}",
      ) || {}
    );
  } catch {
    return {};
  }
}

export function saveDrafts(owner, repo, branch, drafts) {
  if (typeof localStorage === "undefined") return;
  try {
    const key = draftStorageKey(owner, repo, branch);
    if (!drafts || !Object.keys(drafts).length) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(drafts));
  } catch {}
}

/**
 * Replaces a single `METHOD <name>. ... ENDMETHOD.` block inside a full `.clas.abap` source.
 */
export function spliceMethodIntoClassSource(
  fullSource,
  methodName,
  newMethodBody,
) {
  const lines = String(fullSource || "").split(/\r?\n/);
  const targetUp = String(methodName || "").toUpperCase();
  let start = -1,
    end = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*METHOD\s+([^\s.]+)\s*\.\s*$/i);
    if (m && m[1].toUpperCase() === targetUp) {
      start = i;
      continue;
    }
    if (start >= 0 && /^\s*ENDMETHOD\s*\.\s*$/i.test(lines[i])) {
      end = i;
      break;
    }
  }
  const cleanNew = String(newMethodBody || "")
    .replace(/\r\n/g, "\n")
    .trimEnd();
  if (start >= 0 && end >= start) {
    return [
      ...lines.slice(0, start),
      ...cleanNew.split("\n"),
      ...lines.slice(end + 1),
    ].join("\n");
  }
  // If not found yet, append before final ENDCLASS.
  const endClsIdx = lines
    .map((l) => /^\s*ENDCLASS\s*\./i.test(l))
    .lastIndexOf(true);
  if (endClsIdx >= 0) {
    return [
      ...lines.slice(0, endClsIdx),
      "",
      ...cleanNew.split("\n"),
      "",
      ...lines.slice(endClsIdx),
    ].join("\n");
  }
  return fullSource + "\n" + cleanNew + "\n";
}

/**
 * Simple line-level unified diff between original GitHub content and local draft.
 */
export function buildSimpleUnifiedDiff(path, origText = "", newText = "") {
  const a = String(origText || "").split(/\r?\n/);
  const b = String(newText || "").split(/\r?\n/);
  const out = [
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${a.length} +1,${b.length} @@`,
  ];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) out.push(` ${a[i] ?? ""}`);
    else {
      if (i < a.length) out.push(`-${a[i]}`);
      if (i < b.length) out.push(`+${b[i]}`);
    }
  }
  return out.join("\n");
}

function toBase64Utf8(str) {
  if (typeof btoa === "function")
    return btoa(unescape(encodeURIComponent(str)));
  return str;
}

/**
 * Pushes dirty files (additions, modifications, or `null` deletions) to GitHub
 * using the Git Data REST API. Supports direct commit or new branch + Pull Request.
 */
export async function syncDirtyFilesToGitHub({
  owner,
  repo,
  branch = "main",
  token,
  dirtyFiles,
  commitMessage = "chore: update ABAP sources from SAP Blue Crystal Workbench",
  newBranch = "",
  openPr = false,
  prTitle = "",
  prBody = "",
}) {
  if (!token)
    throw new Error(
      'A GitHub Personal Access Token (repo scope) is required to sync changes. Add one in "Connect GitHub Repo".',
    );
  const entries = Object.entries(dirtyFiles || {});
  if (!entries.length) throw new Error("No modified files to sync.");

  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  const api = async (method, path, body = null) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok)
      throw new Error(
        `GitHub ${method} ${path} failed (${r.status}): ${data.message || r.statusText}`,
      );
    return data;
  };

  // 1. Fetch current base branch commit & tree SHA
  const refData = await api(
    "GET",
    `/git/ref/heads/${encodeURIComponent(branch)}`,
  );
  const baseCommitSha = refData.object.sha;
  const commitData = await api("GET", `/git/commits/${baseCommitSha}`);
  const baseTreeSha = commitData.tree.sha;

  // 2. Upload blobs for each modified/added file (null = delete)
  const treeEntries = [];
  for (const [path, content] of entries) {
    if (content === null) {
      treeEntries.push({ path, mode: "100644", type: "blob", sha: null });
    } else {
      const blob = await api("POST", "/git/blobs", {
        content: toBase64Utf8(content),
        encoding: "base64",
      });
      treeEntries.push({ path, mode: "100644", type: "blob", sha: blob.sha });
    }
  }

  // 3. Create tree & commit
  const newTree = await api("POST", "/git/trees", {
    base_tree: baseTreeSha,
    tree: treeEntries,
  });
  const newCommit = await api("POST", "/git/commits", {
    message: commitMessage,
    tree: newTree.sha,
    parents: [baseCommitSha],
  });

  // 4. Update existing branch or create new feature branch
  const targetBranch = (newBranch || "").trim() || branch;
  if (targetBranch !== branch) {
    await api("POST", "/git/refs", {
      ref: `refs/heads/${targetBranch}`,
      sha: newCommit.sha,
    });
  } else {
    await api("PATCH", `/git/refs/heads/${encodeURIComponent(branch)}`, {
      sha: newCommit.sha,
    });
  }

  // 5. Optionally open a Pull Request
  let prUrl = "";
  if (openPr && targetBranch !== branch) {
    const pr = await api("POST", "/pulls", {
      title: prTitle || commitMessage,
      head: targetBranch,
      base: branch,
      body:
        prBody ||
        `Synced ${entries.length} file(s) from SAP Blue Crystal Workbench.`,
    });
    prUrl = pr.html_url || "";
  }

  return {
    commitSha: newCommit.sha,
    commitUrl:
      newCommit.html_url ||
      `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
    branch: targetBranch,
    prUrl,
    fileCount: entries.length,
  };
}
