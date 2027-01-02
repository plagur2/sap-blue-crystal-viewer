/**
 * Classic SAP Desktop 3 ABAP Debugger UI.
 * Displays source with active execution arrow + breakpoints, Call Stack,
 * and Variable Inspector (Locals, me->*, SY-*) with inline value editing.
 */
import { esc, renderAbapEditor } from "./editor.js";

export function renderDebuggerView({ model, debugSession, breakpoints }) {
  if (!debugSession) {
    return `<div class="sap-panel sap-panel-pad muted">No active debug session. Enter <code>/h</code> in the OK-Code box or click a line gutter to set a breakpoint, then press F8.</div>`;
  }
  const frame = debugSession.currentFrame();
  const finished = debugSession.isFinished();
  const obj = frame ? model.oo?.[frame.className] : null;
  const meth = obj?.methods?.find((m) => m.name === frame?.methodName);
  const code = meth?.code || obj?.fullSource || "";
  const bpKeyPrefix = frame ? `${frame.className}|${frame.methodName}|` : "";
  const localBps = new Set();
  if (breakpoints) {
    for (const k of breakpoints) {
      if (k.startsWith(bpKeyPrefix))
        localBps.add(Number(k.slice(bpKeyPrefix.length)));
    }
  }

  const varTab = debugSession.varTab || "locals";
  const inspectMap =
    varTab === "attrs"
      ? frame?.attrs || {}
      : varTab === "sy"
        ? frame?.sy || {}
        : frame?.locals || {};

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <span class="badge" style="background:var(--warning);color:#000;font-weight:700">ABAP DEBUGGER (Desktop 3)</span>
          <strong class="mono">${frame ? `${esc(frame.className)}=>${esc(frame.methodName)} (Line ${frame.line})` : "Execution Finished"}</strong>
          <span class="muted mono">Step ${debugSession.cursor + 1}/${debugSession.frames.length}</span>
        </div>
        <div class="row">
          <button id="btn-dbg-f5" class="sap-btn-primary" ${finished ? "disabled" : ""} title="Single Step (F5)">F5 Step Into</button>
          <button id="btn-dbg-f6" class="sap-btn" ${finished ? "disabled" : ""} title="Step Over (F6)">F6 Step Over</button>
          <button id="btn-dbg-f7" class="sap-btn" ${finished ? "disabled" : ""} title="Return to Caller (F7)">F7 Return</button>
          <button id="btn-dbg-f8" class="sap-btn-back" ${finished ? "disabled" : ""} title="Continue to Next Breakpoint / Watchpoint (F8)">F8 Continue</button>
          <button id="btn-dbg-wp" class="sap-btn" ${finished ? "disabled" : ""} title="Add Watchpoint (break when variable changes)">+ Watchpoint (${debugSession.watchpoints?.size || 0})</button>
          <button id="btn-dbg-stop" class="sap-btn" title="Exit Debugger">Exit Debugger</button>
        </div>
      </div>
      ${
        finished && debugSession.result
          ? `<div class="${debugSession.result.ok ? "status-success" : "status-error"}" style="padding:8px;border-radius:3px">
        ${
          debugSession.result.ok
            ? `&#10004; Completed in ${debugSession.result.durationMs} ms · Returning: <code>${esc(JSON.stringify(debugSession.result.returning ?? null))}</code>`
            : `&#10006; ${esc(debugSession.result.exceptionType || "Error")}: ${esc(debugSession.result.error)}`
        }
      </div>`
          : ""
      }
    </div>

    <div class="grid-2" style="align-items:start">
      <div class="stack">
        ${renderAbapEditor({
          code,
          model,
          title: frame
            ? `Debugger Source: ${frame.className}=>${frame.methodName}`
            : "Debugger Source",
          debugLine: frame ? frame.line : 0,
          jumpLine: frame ? frame.line : 0,
          breakpoints: localBps,
        })}
      </div>

      <div class="stack">
        <div class="sap-panel sap-panel-pad stack">
          <strong>ABAP Call Stack</strong>
          <div class="table-wrap"><table class="alv"><thead><tr><th>Depth</th><th>Program / Class</th><th>Method</th><th>Line</th></tr></thead><tbody>
            ${(frame?.stack || [])
              .slice()
              .reverse()
              .map(
                (sf) => `<tr>
              <td class="mono text-right">${sf.depth}</td>
              <td class="mono">${esc(sf.className)}</td>
              <td class="mono"><strong>${esc(sf.methodName)}</strong></td>
              <td class="mono text-right">${sf.line}</td>
            </tr>`,
              )
              .join("")}
          </tbody></table></div>
        </div>

        <div class="sap-panel sap-panel-pad stack">
          <div class="row-between">
            <strong>Variable Inspector</strong>
            <div class="row">
              <button data-dbg-vtab="locals" class="${varTab === "locals" ? "sap-btn-primary" : "sap-btn"}" style="padding:2px 7px;font-size:11px">Locals</button>
              <button data-dbg-vtab="attrs" class="${varTab === "attrs" ? "sap-btn-primary" : "sap-btn"}" style="padding:2px 7px;font-size:11px">me-&gt;*</button>
              <button data-dbg-vtab="sy" class="${varTab === "sy" ? "sap-btn-primary" : "sap-btn"}" style="padding:2px 7px;font-size:11px">SY-*</button>
            </div>
          </div>
          <div class="table-wrap" style="max-height:320px;overflow:auto"><table class="alv"><thead><tr><th>Variable</th><th>Value</th><th style="width:55px">Edit</th></tr></thead><tbody>
            ${
              Object.entries(inspectMap).length
                ? Object.entries(inspectMap)
                    .map(
                      ([k, v]) => `<tr>
              <td class="mono"><strong>${esc(k)}</strong></td>
              <td class="mono" style="word-break:break-all">${esc(typeof v === "object" ? JSON.stringify(v) : String(v ?? ""))}</td>
              <td>${varTab === "locals" && !finished ? `<button class="sap-btn" style="padding:1px 5px;font-size:10px" data-dbg-edit-var="${esc(k)}">&#9998;</button>` : ""}</td>
            </tr>`,
                    )
                    .join("")
                : `<tr><td colspan="3" class="muted text-center">No variables in scope.</td></tr>`
            }
          </tbody></table></div>
        </div>
      </div>
    </div>
  </div>`;
}
