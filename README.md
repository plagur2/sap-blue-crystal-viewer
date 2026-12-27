# SAP Blue Crystal ABAP Workbench & Live Runtime Viewer

A lightweight, zero-framework, in-browser **SAP Blue Crystal ABAP Workbench** that connects live to any `abapGit` / VS Code ADT GitHub repository, lets you browse, edit, create, debug, unit-test, and execute real ABAP 7.40+ code against a local in-memory HANA DB, and sync changes straight back to GitHub.

## Key Capabilities

| Transaction / Feature | Description |
| :--- | :--- |
| **`SE24`** | Class & Interface Builder with Form/Source views, Where-Used (`Ctrl+Shift+F3`), Double-Click navigation, Type Hierarchy, `+ Add Method`, **Display ↔ Change Mode (`Ctrl+F1`)**, Pretty Printer (`Shift+F1`), Syntax Check (`Ctrl+F2`), Pattern (`Ctrl+F6`), and **Live F8 Test Runner**. |
| **`SE80` (`+ New`)** | Create Classes (`CLAS`), Interfaces (`INTF`), Exceptions (`ZCX_*`), Unit Tests (`FOR TESTING`), Programs (`PROG`), Function Modules (`FUNC`), DDIC (`TABL`/`STRU`/`TTYP`/`DOMA`/`DTEL`/`DDLS`), and Message Classes (`MSAG`) in-browser. |
| **`SE38`** | Executable ABAP Program editor with auto-generated Selection Screens (`PARAMETERS` / `SELECT-OPTIONS`) and `F8` ABAP List (`WRITE`) output. |
| **`SE37`** | Function Builder executing real repo Function Modules or declarative `mockFunctionModules` (`F8` Single Test). |
| **`SE11`** | ABAP Dictionary browser for Tables, Structures, Table Types, Data Elements, Domains, and **CDS Views (`DDLS`) with Live Data Preview (`F8`)**. |
| **`SE16N`** | Local HANA In-Memory Data Browser, **SQL Console** (`INNER`/`LEFT OUTER JOIN`, `GROUP BY`, `HAVING`, `CASE WHEN`, `COALESCE`, plan warnings), Mock HTTP state editor, and **Snapshot Export/Import JSON**. |
| **`/h` Debugger** | Classic SAP Desktop 3 Interactive Debugger with gutter breakpoints, `F5`/`F6`/`F7`/`F8`, Call Stack, and live Variable Inspector (`Locals`, `me->*`, `SY-*`). |
| **`Ctrl+Shift+F10`** | Built-in **ABAP Unit Test Runner** (`CL_ABAP_UNIT_ASSERT`, `CL_OSQL_TEST_ENVIRONMENT`, `class_setup`/`setup`/`teardown`/`class_teardown`). |
| **`SE09` / `SE10` / `STMS`** | Transport Organizer & Import Queue Simulator executing live `IF_EX_CTS_REQUEST_CHECK` release BAdIs & import guards against `E070`/`E07T`/`E071`. |
| **`SEGW` & `/IWFND/GW_CLIENT`** | Auto-discovered OData V2 services with live `$metadata`, `GET EntitySet`, `GET Entity`, and `POST FunctionImport` execution against `DPC_EXT`. |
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
