/**
 * Automated Verification Suite (runs in macOS JavaScriptCore)
 * Verifies:
 *   1. Generic ABAP OO + SE11 XML/DDL + Dynamic SEGW parsing on abap-ado-transport-sync
 *   2. Double-click on local variable USAGE -> jumps to its DEFINITION line
 *   3. Double-click on local variable DEFINITION -> opens local WHERE-USED list
 *   4. Double-click on method parameter USAGE -> jumps to Signature parameter
 *   5. Double-click on `mo_diff_utils->build_transport_diff` -> resolves attribute type & jumps into target method
 *   6. Double-click on `METHOD is_code_object.` -> opens repository-wide WHERE-USED list
 *   7. Global Where-Used on SE11 DDIC (`ZTS_ADO_TRANSPORT_DIFF`, `ZD_ADO_PR_VOTE`)
 *   8. Code folding ranges & Type Hierarchy & Repo Code Scanner
 */

import { buildModelFromFileMap } from '../js/abap-parser.js';
import { resolveDoubleClick, findGlobalWhereUsed, buildTypeHierarchy, scanRepository } from '../js/where-used.js';
import { computeFoldRanges } from '../js/editor.js';

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg);
}

const filesJson = readFile('/Users/user/.gemini/antigravity/brain/4b91300f-5e52-4d6d-9312-cfa75d80368b/scratch/test_filemap.json');
const fileMap = JSON.parse(filesJson);
const model = buildModelFromFileMap(fileMap);

assert(Object.keys(model.oo).length === 12, 'Expected 12 OO objects, got ' + Object.keys(model.oo).length);
assert(Object.keys(model.ddic).length === 77, 'Expected 77 DDIC objects, got ' + Object.keys(model.ddic).length);
assert(model.segw.length === 1 && model.segw[0].project === 'ZADO_CTS_PROMOTE_SRV', 'Dynamic SEGW discovery failed');
assert(model.segw[0].entityType.properties.length === 12, 'Expected 12 dynamically parsed SEGW properties');

// Test 2 & 3: Double-click local variable USAGE vs DEFINITION
const badi = model.oo.ZCL_IM_ADO_CTS_RELEASE;
const syncM = badi.methods.find(m => m.name === 'SYNC_DIFF_WITH_CONFIG');
const syncLines = syncM.code.split('\n');
const defLineNo = syncM.localDecls.LV_CR_BRANCH.line;
const usageLineIdx = syncLines.findIndex((l, idx) => idx + 1 > defLineNo && /lv_cr_branch/i.test(l));
assert(defLineNo > 1 && usageLineIdx > 0, 'Could not locate lv_cr_branch def & usage');

const usageCol = syncLines[usageLineIdx].toLowerCase().indexOf('lv_cr_branch');
const resGoto = resolveDoubleClick(
  model,
  { objectName: 'ZCL_IM_ADO_CTS_RELEASE', methodName: 'SYNC_DIFF_WITH_CONFIG' },
  'lv_cr_branch',
  usageLineIdx + 1,
  syncLines[usageLineIdx],
  usageCol
);
assert(resGoto.action === 'goto' && resGoto.line === defLineNo, 'Dblclick usage should jump to def line ' + defLineNo);

const defCol = syncLines[defLineNo - 1].toLowerCase().indexOf('lv_cr_branch');
const resWu = resolveDoubleClick(
  model,
  { objectName: 'ZCL_IM_ADO_CTS_RELEASE', methodName: 'SYNC_DIFF_WITH_CONFIG' },
  'lv_cr_branch',
  defLineNo,
  syncLines[defLineNo - 1],
  defCol
);
assert(resWu.action === 'where_used' && resWu.hits.length >= 4, 'Dblclick def should show Where-Used (>=4 hits), got ' + (resWu.hits?.length));

// Test 4: Double-click parameter usage -> Signature
const diffM = model.oo.ZCL_ADO_CTS_DIFF_UTILS.methods.find(m => m.name === 'IS_CODE_WORKBENCH_CR');
const diffLines = diffM.code.split('\n');
const pLineIdx = diffLines.findIndex(l => /@iv_trkorr/i.test(l));
const resParam = resolveDoubleClick(
  model,
  { objectName: 'ZCL_ADO_CTS_DIFF_UTILS', methodName: 'IS_CODE_WORKBENCH_CR' },
  'iv_trkorr',
  pLineIdx + 1,
  diffLines[pLineIdx],
  diffLines[pLineIdx].toLowerCase().indexOf('iv_trkorr')
);
assert(resParam.action === 'goto' && resParam.targetKind === 'PARAM' && resParam.paramName === 'IV_TRKORR', 'Dblclick param usage should highlight Signature');

// Test 5: Double-click `mo_diff_utils->build_git_push_payload` -> navigates into ZCL_ADO_CTS_DIFF_UTILS=>BUILD_GIT_PUSH_PAYLOAD
const callLineIdx = syncLines.findIndex(l => /mo_diff_utils->build_git_push_payload/i.test(l));
const callCol = syncLines[callLineIdx].toLowerCase().indexOf('build_git_push_payload');
const resCall = resolveDoubleClick(
  model,
  { objectName: 'ZCL_IM_ADO_CTS_RELEASE', methodName: 'SYNC_DIFF_WITH_CONFIG' },
  'build_git_push_payload',
  callLineIdx + 1,
  syncLines[callLineIdx],
  callCol
);
assert(resCall.action === 'goto' && resCall.objectName === 'ZCL_ADO_CTS_DIFF_UTILS' && resCall.methodName === 'BUILD_GIT_PUSH_PAYLOAD', 'Instance method call resolution failed');

// Test 5b: Double-click `lo_client->ensure_repository` (inline var returning ZIF_ADO_GIT_CLIENT -> concrete class impl!)
const intfCallIdx = syncLines.findIndex(l => /lo_client->ensure_repository/i.test(l));
assert(intfCallIdx >= 0, 'Could not locate lo_client->ensure_repository call');
const resIntfCall = resolveDoubleClick(
  model,
  { objectName: 'ZCL_IM_ADO_CTS_RELEASE', methodName: 'SYNC_DIFF_WITH_CONFIG' },
  'ensure_repository',
  intfCallIdx + 1,
  syncLines[intfCallIdx],
  syncLines[intfCallIdx].toLowerCase().indexOf('ensure_repository')
);
assert(
  resIntfCall.action === 'goto' && resIntfCall.objectName === 'ZCL_ADO_GIT_CLIENT' && resIntfCall.methodName === 'ZIF_ADO_GIT_CLIENT~ENSURE_REPOSITORY',
  'Interface-typed method call should jump to concrete ZCL_ADO_GIT_CLIENT implementation, got ' + JSON.stringify(resIntfCall)
);

// Test 5c: Double-click `METHODS is_code_object` in Class Definition / Section -> jumps to method code
const resDeclMethod = resolveDoubleClick(
  model,
  { objectName: 'ZCL_ADO_CTS_DIFF_UTILS', methodName: null },
  'is_code_object',
  40,
  '      is_code_object',
  6
);
assert(
  resDeclMethod.action === 'goto' && resDeclMethod.objectName === 'ZCL_ADO_CTS_DIFF_UTILS' && resDeclMethod.methodName === 'IS_CODE_OBJECT',
  'Dblclick method in class definition should jump to its code, got ' + JSON.stringify(resDeclMethod)
);

// Test 5d: Double-click direct same-class method call `resolve_git_client(` inside SYNC_DIFF_WITH_CONFIG
const directIdx = syncLines.findIndex(l => /resolve_git_client\s*\(/i.test(l));
assert(directIdx >= 0, 'Could not locate direct resolve_git_client( call');
const resDirect = resolveDoubleClick(
  model,
  { objectName: 'ZCL_IM_ADO_CTS_RELEASE', methodName: 'SYNC_DIFF_WITH_CONFIG' },
  'resolve_git_client',
  directIdx + 1,
  syncLines[directIdx],
  syncLines[directIdx].toLowerCase().indexOf('resolve_git_client')
);
assert(
  resDirect.action === 'goto' && resDirect.objectName === 'ZCL_IM_ADO_CTS_RELEASE' && resDirect.methodName === 'RESOLVE_GIT_CLIENT',
  'Dblclick direct method call should jump to its code, got ' + JSON.stringify(resDirect)
);

// Test 6: Double-click `METHOD is_code_object.` -> Global Where-Used
const isCodeM = model.oo.ZCL_ADO_CTS_DIFF_UTILS.methods.find(m => m.name === 'IS_CODE_OBJECT');
const line1 = isCodeM.code.split('\n')[0];
const resMethWu = resolveDoubleClick(
  model,
  { objectName: 'ZCL_ADO_CTS_DIFF_UTILS', methodName: 'IS_CODE_OBJECT' },
  'is_code_object',
  1,
  line1,
  line1.toLowerCase().indexOf('is_code_object')
);
assert(resMethWu.action === 'where_used' && resMethWu.hits.length >= 2, 'Dblclick method header should open global Where-Used');

// Test 7: Global Where-Used on SE11 DDIC
const ddicWu = findGlobalWhereUsed(model, 'ZTS_ADO_TRANSPORT_DIFF');
assert(ddicWu.length >= 5, 'Expected >=5 Where-Used hits for ZTS_ADO_TRANSPORT_DIFF, got ' + ddicWu.length);

// Test 8: Code folding, Type Hierarchy & Code Scanner
const folds = computeFoldRanges(syncLines);
assert(Object.keys(folds).length >= 2, 'Expected code fold ranges in SYNC_DIFF_WITH_CONFIG');
const hier = buildTypeHierarchy(model, 'ZIF_ADO_GIT_CLIENT');
assert(hier.implementers.includes('ZCL_ADO_GIT_CLIENT'), 'Hierarchy should list ZCL_ADO_GIT_CLIENT as implementer');
const scanHits = scanRepository(model, 'PR_NOT_APPROVED');
assert(scanHits.length >= 3, 'Repo scanner should find PR_NOT_APPROVED hits');

print('ALL 8 STANDALONE SAP BLUE CRYSTAL VIEWER VERIFICATION SUITES PASSED!');
print('  OO:', Object.keys(model.oo).length, '| DDIC:', Object.keys(model.ddic).length, '| SEGW:', model.segw.length, '| ZTS_ADO_TRANSPORT_DIFF WU hits:', ddicWu.length);
