/**
 * Automated Verification Suite (runs in macOS JavaScriptCore)
 * Verifies:
 *   1. Generic ABAP OO + SE11 XML/DDL + Dynamic SEGW + HANA Seed parsing
 *   2. Double-click navigation (local def/usage, params, instance/interface/direct calls, global Where-Used)
 *   3. Code folding, Type Hierarchy & Repo Code Scanner
 *   4. Local HANA DB (DDIC auto-discovery, Open SQL, ad-hoc HANA SQL console, mutations, reset)
 *   5. In-browser ABAP 7.40+ Runtime executing all 8 real CTS <-> ADO scenarios end-to-end
 *   6. SE24 F8 Test Runner & SE16N UI rendering
 */

import { buildModelFromFileMap } from "../js/abap-parser.js";
import {
  resolveDoubleClick,
  findGlobalWhereUsed,
  buildTypeHierarchy,
  scanRepository,
} from "../js/where-used.js";
import { computeFoldRanges } from "../js/editor.js";
import { HanaDB } from "../js/hana-db.js";
import { AbapRuntime } from "../js/abap-runtime.js";
import { renderSe24TestRunner, renderSe16n } from "../js/runner-ui.js";

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERTION FAILED: " + msg);
}

const fileMapPath =
  (typeof arguments !== "undefined" && arguments[0]) ||
  "/Users/user/.gemini/antigravity/brain/e467086a-8fe5-4230-9f63-cecce19cc72f/scratch/filemap.json";
const filesJson = readFile(fileMapPath);
const fileMap = JSON.parse(filesJson);
const model = buildModelFromFileMap(fileMap);

// 1. Model & Seed discovery
assert(
  Object.keys(model.oo).length === 12,
  "Expected 12 OO objects, got " + Object.keys(model.oo).length,
);
assert(
  Object.keys(model.ddic).length === 77,
  "Expected 77 DDIC objects, got " + Object.keys(model.ddic).length,
);
assert(
  model.segw.length === 1 && model.segw[0].project === "ZADO_CTS_PROMOTE_SRV",
  "Dynamic SEGW discovery failed",
);
assert(
  model.sandboxSeed &&
    model.sandboxSeed.tables &&
    model.sandboxSeed.scenarios.length === 8,
  "HANA seed auto-discovery failed",
);

// 2. Navigation & Where-Used
const badi = model.oo.ZCL_IM_ADO_CTS_RELEASE;
const syncM = badi.methods.find((m) => m.name === "SYNC_DIFF_WITH_CONFIG");
const syncLines = syncM.code.split("\n");
const defLineNo = syncM.localDecls.LV_CR_BRANCH.line;
const usageLineIdx = syncLines.findIndex(
  (l, idx) => idx + 1 > defLineNo && /lv_cr_branch/i.test(l),
);
assert(
  defLineNo > 1 && usageLineIdx > 0,
  "Could not locate lv_cr_branch def & usage",
);

const resGoto = resolveDoubleClick(
  model,
  { objectName: "ZCL_IM_ADO_CTS_RELEASE", methodName: "SYNC_DIFF_WITH_CONFIG" },
  "lv_cr_branch",
  usageLineIdx + 1,
  syncLines[usageLineIdx],
  syncLines[usageLineIdx].toLowerCase().indexOf("lv_cr_branch"),
);
assert(
  resGoto.action === "goto" && resGoto.line === defLineNo,
  "Dblclick usage should jump to def line " + defLineNo,
);

const resWu = resolveDoubleClick(
  model,
  { objectName: "ZCL_IM_ADO_CTS_RELEASE", methodName: "SYNC_DIFF_WITH_CONFIG" },
  "lv_cr_branch",
  defLineNo,
  syncLines[defLineNo - 1],
  syncLines[defLineNo - 1].toLowerCase().indexOf("lv_cr_branch"),
);
assert(
  resWu.action === "where_used" && resWu.hits.length >= 4,
  "Dblclick def should show Where-Used",
);

const callLineIdx = syncLines.findIndex((l) =>
  /mo_diff_utils->build_git_push_payload/i.test(l),
);
const resCall = resolveDoubleClick(
  model,
  { objectName: "ZCL_IM_ADO_CTS_RELEASE", methodName: "SYNC_DIFF_WITH_CONFIG" },
  "build_git_push_payload",
  callLineIdx + 1,
  syncLines[callLineIdx],
  syncLines[callLineIdx].toLowerCase().indexOf("build_git_push_payload"),
);
assert(
  resCall.action === "goto" &&
    resCall.objectName === "ZCL_ADO_CTS_DIFF_UTILS" &&
    resCall.methodName === "BUILD_GIT_PUSH_PAYLOAD",
  "Instance method call resolution failed",
);

// 3. Folding, Hierarchy & Scanner
assert(
  Object.keys(computeFoldRanges(syncLines)).length >= 2,
  "Expected code fold ranges",
);
assert(
  buildTypeHierarchy(model, "ZIF_ADO_GIT_CLIENT").implementers.includes(
    "ZCL_ADO_GIT_CLIENT",
  ),
  "Hierarchy check failed",
);
assert(
  scanRepository(model, "PR_NOT_APPROVED").length >= 3,
  "Repo scanner check failed",
);
assert(
  findGlobalWhereUsed(model, "ZTS_ADO_TRANSPORT_DIFF").length >= 5,
  "DDIC Where-Used check failed",
);

// 4. Local HANA DB & Ad-Hoc SQL Console
const db = new HanaDB({ model, seed: model.sandboxSeed });
assert(db.listTables().length >= 10, "Expected >=10 HANA tables");
const showRes = db.executeSql("SHOW TABLES");
assert(showRes.rows.length >= 10, "SHOW TABLES failed");
const crSql = db.executeSql(
  "SELECT TRKORR, TRFUNCTION FROM E070 WHERE TRFUNCTION = 'K' ORDER BY TRKORR",
);
assert(
  crSql.rows.length === 5 && crSql.rows[0].TRKORR === "DEVK900101",
  "Ad-hoc HANA SELECT failed",
);

// 5. Real ABAP Runtime End-to-End Scenarios
const rt = new AbapRuntime(model, db);

// 5a. Real LCS Diff
const diffRes = rt.executeMethod({
  className: "ZCL_ADO_CTS_DIFF_UTILS",
  methodName: "BUILD_TASK_DIFF",
  inputs: { IV_TASK_TRKORR: "DEVK900105" },
});
assert(
  diffRes.ok &&
    diffRes.returning.TRKORR === "DEVK900101" &&
    diffRes.returning.OBJECT_COUNT === 2 &&
    diffRes.returning.TOTAL_ADDED > 0 &&
    diffRes.returning.TOTAL_REMOVED > 0,
  "BUILD_TASK_DIFF failed",
);
assert(
  diffRes.returning.OBJECTS[0].UNIFIED_DIFF.includes("--- a/"),
  "Unified diff missing header",
);

// 5b. End-to-End Task Sync -> Mock ADO Push + PR #105 + HANA ZADO_CR_PR_MAP & E070A persistence
const syncRes = rt.executeMethod({
  className: "ZCL_IM_ADO_CTS_RELEASE",
  methodName: "SYNC_TASK_TO_ADO",
  inputs: { IV_TASK_TRKORR: "DEVK900105" },
});
assert(
  syncRes.ok &&
    syncRes.returning.ADO_PR_ID === 105 &&
    syncRes.returning.ADO_BRANCH === "cr/devk900101",
  "SYNC_TASK_TO_ADO failed: " + JSON.stringify(syncRes),
);
assert(
  syncRes.mutations.length === 3,
  "Expected 3 HANA DB mutations (ZADO_CR_PR_MAP + 2 E070A), got " +
    syncRes.mutations.length,
);
assert(
  syncRes.httpTrace.length === 6,
  "Expected 6 mock ADO HTTP calls, got " + syncRes.httpTrace.length,
);

// 5c. Newly created PR #105 is unapproved -> PR Guard MUST block DEVK900101!
const guardNewBlocked = rt.executeMethod({
  className: "ZCL_IM_ADO_PR_GUARD",
  methodName: "VERIFY_PR_APPROVED_FOR_CR",
  inputs: { IV_TRKORR: "DEVK900101" },
});
assert(
  !guardNewBlocked.ok &&
    guardNewBlocked.exceptionType === "ZCX_ADO_CTS_ERROR" &&
    guardNewBlocked.exceptionAttrs.MV_HTTP_STATUS === 412,
  "PR Guard should block newly created unapproved PR #105",
);

// 5d. Approve PR #105 in mock ADO -> PR Guard MUST now PASS DEVK900101!
const pr105 = db.mockHttp.pullRequests.find((p) => p.pullRequestId === 105);
pr105.reviewers = [
  { id: "rev-01", displayName: "Lead", vote: 10, isRequired: true },
];
const guardNewPassed = rt.executeMethod({
  className: "ZCL_IM_ADO_PR_GUARD",
  methodName: "VERIFY_PR_APPROVED_FOR_CR",
  inputs: { IV_TRKORR: "DEVK900101" },
});
assert(
  guardNewPassed.ok &&
    guardNewPassed.returning.IS_APPROVED === "X" &&
    guardNewPassed.returning.PR_ID === 105,
  "PR Guard should pass after approving PR #105",
);

// 5e. Rejected PR #104 blocked, Customizing CR DEVK900200 bypassed
const guardRej = rt.executeMethod({
  className: "ZCL_IM_ADO_PR_GUARD",
  methodName: "VERIFY_PR_APPROVED_FOR_CR",
  inputs: { IV_TRKORR: "DEVK900104" },
});
assert(
  !guardRej.ok && guardRej.error.includes("rejection"),
  "PR Guard should block rejected PR #104",
);

const guardCust = rt.executeMethod({
  className: "ZCL_IM_ADO_PR_GUARD",
  methodName: "VERIFY_PR_APPROVED_FOR_CR",
  inputs: { IV_TRKORR: "DEVK900200" },
});
assert(
  guardCust.ok &&
    guardCust.returning.IS_CODE_WB_CR === "" &&
    guardCust.returning.IS_APPROVED === "X",
  "PR Guard should bypass Customizing CR",
);

// 5f. Promote completed PR #103 -> STMS import to QAS
const promoRes = rt.executeMethod({
  className: "ZCL_ADO_CTS_PROMOTER",
  methodName: "PROMOTE_BY_PULL_REQUEST",
  inputs: {
    IS_REQUEST: {
      TRKORR: "DEVK900103",
      REPOSITORY_ID: "repo-fin-001",
      PULL_REQUEST_ID: 103,
      TARGET_SYSTEM: "QAS",
      TARGET_CLIENT: "200",
      DRY_RUN: "",
      FORCE_IMPORT: "",
    },
  },
});
assert(
  promoRes.ok &&
    promoRes.returning.IMPORT_STATUS === "IMPORTED" &&
    promoRes.returning.RETURN_CODE === 0,
  "STMS promotion failed",
);

// 5g. List promotions returns updated HANA rows
const listRes = rt.executeMethod({
  className: "ZCL_ADO_CTS_PROMOTER",
  methodName: "LIST_PROMOTIONS",
  inputs: { IV_SAP_PROJECT: "ZFINANCE", IV_IMPORT_STATUS: "" },
});
assert(
  listRes.ok && listRes.returning.length === 3,
  "Expected 3 ZFINANCE rows in ZADO_CR_PR_MAP, got " +
    listRes.returning?.length,
);

// 5h. Reset to seed restores original state
db.resetToSeed();
assert(
  db.getTable("ZADO_CR_PR_MAP").rows.length === 3 &&
    !db.mockHttp.pullRequests.some((p) => p.pullRequestId === 105),
  "Reset to seed failed",
);

// 6. UI Renderer sanity check
const runnerHtml = renderSe24TestRunner({
  model,
  db,
  runtime: rt,
  session: { objectName: "ZCL_IM_ADO_CTS_RELEASE", activeMethod: null },
  runnerState: {
    methodName: "SYNC_TASK_TO_ADO",
    inputs: { IV_TASK_TRKORR: "DEVK900105" },
    lastResult: syncRes,
    resultTab: "output",
  },
});
assert(
  runnerHtml.includes("SE24 Test Environment (F8)") &&
    runnerHtml.includes("ADO_PR_ID"),
  "SE24 F8 runner HTML render failed",
);

const se16Html = renderSe16n({
  db,
  session: { tcode: "SE16N" },
  se16State: { tableName: "ZADO_CR_PR_MAP", subTab: "data", filter: "" },
});
assert(
  se16Html.includes("Max. No. of Hits") && se16Html.includes("DEVK900103"),
  "SE16N HTML render failed",
);

print(
  "ALL VERIFICATION SUITES PASSED (PARSER + NAVIGATION + LOCAL HANA DB + REAL ABAP RUNTIME + SE24 F8 + SE16N)!",
);
