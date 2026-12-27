# SAP Blue Crystal ABAP Workbench & Live Runtime Viewer

A lightweight, zero-framework, in-browser **SAP Blue Crystal ABAP Workbench** that connects live to any `abapGit` / VS Code ADT GitHub repository, lets you browse, edit, create, debug, unit-test, and execute real ABAP 7.40+ code against a local in-memory HANA DB, and sync changes straight back to GitHub.

## Key Capabilities

| Transaction / Feature | Description |
| :--- | :--- |
| **`SE24`** | Class & Interface Builder with Form/Source views, Where-Used (`Ctrl+Shift+F3`), Double-Click navigation, Type Hierarchy, `+ Add Method`, **Live Syntax-Highlighted Change Mode (`Ctrl+F1`)**, **ADT Code Completion (`Ctrl+Space`)**, **Quick-Fix (`Ctrl+1`)**, **Element Info (`F2`)**, **Activate (`Ctrl+F3`)**, Pretty Printer (`Shift+F1`), Syntax Check (`Ctrl+F2`), Pattern (`Ctrl+F6`), and **Live F8 Test Runner (List/WRITE & `CL_SALV_TABLE` ALV Grid)**. |
| **`SE80` (`+ New`)** | Create Classes (`CLAS`), Interfaces (`INTF`), Exceptions (`ZCX_*`), Unit Tests (`FOR TESTING`), Programs (`PROG`), Function Modules (`FUNC`), DDIC (`TABL`/`STRU`/`TTYP`/`DOMA`/`DTEL`/`DDLS`), and Message Classes (`MSAG`) in-browser. |
| **`SE38`** | Executable ABAP Program editor with auto-generated Selection Screens (`PARAMETERS` / `SELECT-OPTIONS`), **Selection Variants**, **`F4` Value Help**, and `F8` ABAP List (`WRITE`/`ULINE`/`SKIP`) & `CL_SALV_TABLE` ALV Grid output. |
| **`SE37`** | Function Builder executing real repo Function Modules, `ENQUEUE_*`/`DEQUEUE_*` lock objects, or declarative `mockFunctionModules` (`F8` Single Test). |
| **`SE11`** | ABAP Dictionary browser for Tables, Structures, Table Types, Data Elements, Domains, **RAP BDEFs**, and **CDS Views (`DDLS`) with Live Data Preview (`F8`) & Fiori Elements Preview**. |
| **`SE16N` / `SM30`** | Local HANA In-Memory Data Browser, **SQL Console** (`INNER`/`LEFT OUTER JOIN`, `GROUP BY`, `HAVING`, `CASE WHEN`, `COALESCE`, plan warnings), `SM30` inline Table Maintenance, Mock HTTP state editor, and **Snapshot Export/Import JSON**. |
| **`/h` Debugger** | Classic SAP Desktop 3 Interactive Debugger with gutter breakpoints, **Watchpoints**, `F5`/`F6`/`F7`/`F8`, Call Stack, and live Variable Inspector (`Locals`, `me->*`, `SY-*`). |
| **`Ctrl+Shift+F10`** | Built-in **ABAP Unit Test Runner** (`CL_ABAP_UNIT_ASSERT`, `CL_OSQL_TEST_ENVIRONMENT`, `class_setup`/`setup`/`teardown`/`class_teardown`). |
| **`SE09` / `SE10` / `STMS`** | Transport Organizer & Import Queue Simulator executing live `IF_EX_CTS_REQUEST_CHECK` release BAdIs & import guards against `E070`/`E07T`/`E071`. |
| **`SEGW` / `/IWFND/GW_CLIENT` / `FIORI`** | Auto-discovered OData V2 services (`$metadata`, `GET EntitySet`/`Entity`, `POST FunctionImport` against `DPC_EXT`), RAP EML (`READ`/`MODIFY ENTITIES`), and Fiori Elements List Report Preview. |
| **`SU53` / `PFCG` / `SU01` / `SM12`** | Real `AUTHORITY-CHECK` evaluation with `SU53` failure log, `PFCG`/`SU01` user/role editor, and `SM12` Lock Entries viewer. |
| **`ST05` / `SAT` / `SM37` / `SP01`** | SQL Performance Trace (`ST05`), ABAP Hit-List Profiler (`SAT`), Background Job Runner (`SM37`), and Spool Viewer (`SP01`). |
| **`SE91` / `SE18` / `SE19` / `ST22` / `SLG1` / `SM59`** | Message Maintenance, BAdI Builder, Short Dump viewer, Application Log viewer, and RFC/HTTP Destination configuration. |
| **`ATC` / `CALLGRAPH` / `DIFF`** | Static Code Inspector checks, interactive SVG Call/Dependency Graph, and GitHub Branch/PR Diff Mode. |
| **Live GitHub Sync & Starter Template** | Review unified diffs and commit/open PRs directly to GitHub, or bootstrap a fresh ABAP project in one click via `plagur2/abap-viewer-starter-template`. |

## Architecture & Separation of Concerns
- **100% Generic Runtime**: This viewer contains **zero hardcoded SAP BAPI/FM business logic**. All repository-specific seed tables, mock HTTP responses, declarative `mockFunctionModules`, and F8 test scenarios live inside each ABAP repo's `sandbox/hana-seed.json` (validated against [`sandbox/hana-seed.schema.json`](sandbox/hana-seed.schema.json)).
- **Minified Deployments**: GitHub Pages deployments run `esbuild` (`npm run build`) to minify JS/CSS and lazy-load the ABAP interpreter only when F8 / Unit Tests / SE09 / GW_CLIENT is invoked.

## Verification
```bash
# Runs parser, navigation, local HANA DB, ABAP runtime, SE24 F8 & SE16N suites
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/verify.js
```
