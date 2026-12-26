# SAP Blue Crystal ABAP Viewer (SE24 / SE11 / SEGW / SE80)

A standalone, zero-build **SAP GUI Blue Crystal** read-only ABAP browser that connects **live** to any compatible `abapGit` / VS Code ADT GitHub repository — no SAP GUI installation required.

- **Live Site (GitHub Pages)**: https://plagur2.github.io/sap-blue-crystal-viewer/
- **Default Connected Repo**: `plagur2/abap-ado-transport-sync` (`main`)
- **Deep Link Any Repo**: `https://plagur2.github.io/sap-blue-crystal-viewer/?repo=<owner>/<repo>&branch=<branch>`

---

## Features (Full Read-Only SAP ABAP Editor Experience)

1. **Authentic SAP GUI Blue Crystal Theme** (+ optional Dark toggle)
   - Icy blue shell header, circular green Enter (`✓`) OK-Code bar, green Back (`F3`), yellow Exit (`/n`), red Cancel (`/i`), Blue Crystal SE24 tab bar, ALV grid striping, and classic SAP ABAP Editor syntax colors.
2. **Authentic SAP OK-Code Command Field (`/n`, `/o`, `/i`)**
   - Inside a transaction (`SE24`, `SE11`, `SEGW`), you must use **`/nSE11`** (replace session) or **`/oSE11`** (open in a new SAP session tab, up to 6 concurrent sessions).
   - **`/n`** returns to **SAP Easy Access (`SESSION_MANAGER`)**, where bare `SE11`, `SE24`, or `SEGW` works directly; **`/i`** closes the current session.
3. **Smart Double-Click Navigation & Where-Used (`Ctrl+Shift+F3`)**
   - **Single-click** any identifier → highlights all occurrences in the editor and displays its inferred type/scope in the SAP Status Bar.
   - **Double-click a usage** of a local variable → jumps straight to its `DATA(...)` / `DATA` declaration line.
   - **Double-click a definition** (local variable declaration, `METHOD foo.`, parameter row in Signature, attribute row in Attributes tab, class header, or SE11 DDIC object) → opens the **Where-Used List** dock at the bottom (scoped to the method for locals/params, or repository-wide for globals/methods/attributes/DDIC).
   - **Double-click a method call** (`mo_diff_utils->build_git_push_payload`, `zcl_...=>is_code_object`) → resolves the receiver's declared type and jumps directly into the target method's ABAP code.
4. **Full ABAP Editor View Features**
   - **SE24 Tabs**: *Properties, Interfaces, Friends, Attributes, Methods, Events, Types, Aliases*
   - **Form-Based / Source Code-Based**, **Public / Protected / Private Sections**, **Local Defs (`CCDEF`) / Local Imps (`CCIMP`) / Unit Tests**, **Signature** toggle, **Code Folding (`−`/`+`)**, **In-Editor Find (`Ctrl+F`)**, **Go to Line (`Ctrl+G`)**, **Word Wrap**, **Copy ABAP**, **Type Hierarchy**, **SE80 Expandable Object Tree**, and **Repository Code Scanner (`Ctrl+Shift+F`)**.
5. **Connect Any Compatible GitHub Repository**
   - Click **Connect GitHub Repo** to load any public repo (or private repo with a session-only GitHub PAT) using `abapGit` / VS Code ADT file formats (`*.clas.abap`, `*.clas.xml`, `*.clas.locals_def/imp.abap`, `*.intf.abap`, `*.prog.abap`, `*.doma.xml`, `*.dtel.xml`, `*.tabl.xml`, `*.ttyp.xml`, `*.tabl.asdbtab`, `*.stru.asstruc`, `*.ddls.asddls`).
   - Dynamically discovers **SEGW** OData V2 services from any `*MPC_EXT*` / `*DPC_EXT*` classes in the connected repository.
