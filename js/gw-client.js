/**
 * SAP Gateway Client (/IWFND/GW_CLIENT) — Live OData V2 Tester.
 * Auto-populated from MODEL.segw (MPC_EXT / DPC_EXT), executes GET EntitySet/Entity,
 * $metadata, and POST Function Imports against DPC_EXT via AbapRuntime + HanaDB.
 */
import { esc } from "./editor.js";

export function buildODataMetadataXml(service) {
  const ent = service.entityType || {};
  const props = (ent.properties || [])
    .map(
      (p) =>
        `        <Property Name="${p.name}" Type="${p.edm.replace(/\(\d+\)/, "")}"${p.key ? ' Nullable="false"' : ""} />`,
    )
    .join("\n");
  const keys = (ent.properties || [])
    .filter((p) => p.key)
    .map((p) => `          <PropertyRef Name="${p.name}" />`)
    .join("\n");
  const fi = service.functionImport
    ? `
        <FunctionImport Name="${service.functionImport.name}" m:HttpMethod="${service.functionImport.httpMethod || "POST"}">
${(service.functionImport.parameters || []).map((p) => `          <Parameter Name="${p.name}" Type="${p.edm.replace(/\(\d+\)/, "")}" Mode="In" />`).join("\n")}
        </FunctionImport>`
    : "";

  return `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx">
  <edmx:DataServices m:DataServiceVersion="2.0" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">
    <Schema Namespace="${service.project}" xmlns="http://schemas.microsoft.com/ado/2008/09/edm">
      <EntityType Name="${ent.name || "Entity"}">
        <Key>\n${keys}\n        </Key>
${props}
      </EntityType>
      <EntityContainer Name="${service.project}_Entities" m:IsDefaultEntityContainer="true">
        <EntitySet Name="${ent.entitySet || "EntitySet"}" EntityType="${service.project}.${ent.name || "Entity"}" />${fi}
      </EntityContainer>
    </Schema>
  </edmx:DataServices>
</edmx:Edmx>`;
}

export function executeGatewayRequest({
  model,
  db,
  runtime,
  serviceIdx = 0,
  method = "GET",
  uri = "",
  bodyJson = "",
}) {
  const t0 = Date.now();
  const svc = model?.segw?.[serviceIdx];
  if (!svc)
    return {
      status: 404,
      reason: "Not Found",
      durationMs: 0,
      contentType: "application/json",
      body: JSON.stringify(
        { error: { message: "No SEGW service found in repository." } },
        null,
        2,
      ),
    };

  const cleanUri = String(uri || "").trim();
  if (cleanUri.includes("$metadata")) {
    return {
      status: 200,
      reason: "OK",
      durationMs: Date.now() - t0,
      contentType: "application/xml",
      body: buildODataMetadataXml(svc),
      sqlCount: 0,
    };
  }

  const dpcCls = model.oo?.[svc.dpcExt];
  if (!dpcCls) {
    return {
      status: 500,
      reason: "Internal Server Error",
      durationMs: 0,
      contentType: "application/json",
      body: JSON.stringify(
        { error: { message: `DPC_EXT class ${svc.dpcExt} not found.` } },
        null,
        2,
      ),
    };
  }

  const seg = cleanUri.split("?")[0].split("/").filter(Boolean).pop() || "";
  const queryStr = cleanUri.includes("?") ? cleanUri.split("?")[1] : "";
  const queryParams = {};
  if (queryStr) {
    for (const pair of queryStr.split("&")) {
      const [k, v] = pair.split("=");
      if (k)
        queryParams[decodeURIComponent(k).toUpperCase()] = decodeURIComponent(
          v || "",
        ).replace(/^'|'$/g, "");
    }
  }

  // Function Import (POST or GET action)
  if (
    svc.functionImport &&
    seg.toUpperCase() === svc.functionImport.name.toUpperCase()
  ) {
    const actMeth = dpcCls.methods.find(
      (m) => m.name.includes("EXECUTE_ACTION") && m.code,
    );
    if (!actMeth)
      return {
        status: 501,
        reason: "Not Implemented",
        durationMs: 0,
        contentType: "application/json",
        body: JSON.stringify(
          { error: { message: "EXECUTE_ACTION not implemented in DPC_EXT." } },
          null,
          2,
        ),
      };
    let bodyObj = {};
    if (bodyJson.trim()) {
      try {
        bodyObj = JSON.parse(bodyJson);
      } catch {}
    }
    const itParam = [
      ...Object.entries(queryParams).map(([NAME, VALUE]) => ({ NAME, VALUE })),
      ...Object.entries(bodyObj).map(([k, v]) => ({
        NAME: k.toUpperCase(),
        VALUE: String(v),
      })),
    ];
    const res = runtime.executeMethod({
      className: dpcCls.name,
      methodName: actMeth.name,
      inputs: {
        IV_ACTION_NAME: svc.functionImport.name,
        IT_PARAMETER: itParam,
      },
    });
    if (!res.ok) {
      return {
        status: 400,
        reason: "Bad Request",
        durationMs: res.durationMs,
        contentType: "application/json",
        body: JSON.stringify(
          {
            error: {
              code: res.exceptionType || "SY/530",
              message: { lang: "en", value: res.error },
            },
          },
          null,
          2,
        ),
        sqlCount: res.sqlTrace?.length || 0,
      };
    }
    return {
      status: 200,
      reason: "OK",
      durationMs: res.durationMs,
      contentType: "application/json",
      body: JSON.stringify(
        { d: res.exporting?.ER_DATA || res.exporting || { ok: true } },
        null,
        2,
      ),
      sqlCount: res.sqlTrace?.length || 0,
    };
  }

  // Entity Read: EntitySet('KEY')
  const keyMatch = seg.match(/^([^(]+)\(([^)]+)\)$/);
  if (keyMatch) {
    const getEnt = dpcCls.methods.find(
      (m) =>
        m.name.includes("GET_ENTITY") &&
        !m.name.includes("GET_ENTITYSET") &&
        m.code,
    );
    const rawKey = keyMatch[2].replace(/^'|'$/g, "");
    const keyProp = (svc.entityType?.properties || []).find((p) => p.key);
    const itKeyTab = [{ NAME: keyProp ? keyProp.name : "ID", VALUE: rawKey }];
    if (getEnt) {
      const res = runtime.executeMethod({
        className: dpcCls.name,
        methodName: getEnt.name,
        inputs: {
          IV_ENTITY_NAME: svc.entityType?.name || "",
          IT_KEY_TAB: itKeyTab,
        },
      });
      if (!res.ok) {
        return {
          status: 404,
          reason: "Not Found",
          durationMs: res.durationMs,
          contentType: "application/json",
          body: JSON.stringify(
            { error: { message: { lang: "en", value: res.error } } },
            null,
            2,
          ),
          sqlCount: res.sqlTrace?.length || 0,
        };
      }
      return {
        status: 200,
        reason: "OK",
        durationMs: res.durationMs,
        contentType: "application/json",
        body: JSON.stringify(
          { d: res.exporting?.ER_ENTITY || res.exporting || {} },
          null,
          2,
        ),
        sqlCount: res.sqlTrace?.length || 0,
      };
    }
  }

  // EntitySet Query: GET EntitySet
  const getSet = dpcCls.methods.find(
    (m) => m.name.includes("GET_ENTITYSET") && m.code,
  );
  if (!getSet) {
    return {
      status: 501,
      reason: "Not Implemented",
      durationMs: 0,
      contentType: "application/json",
      body: JSON.stringify(
        { error: { message: "GET_ENTITYSET not implemented in DPC_EXT." } },
        null,
        2,
      ),
    };
  }
  const res = runtime.executeMethod({
    className: dpcCls.name,
    methodName: getSet.name,
    inputs: {
      IV_ENTITY_NAME: svc.entityType?.name || "",
      IV_ENTITY_SET_NAME: svc.entityType?.entitySet || "",
    },
  });
  if (!res.ok) {
    return {
      status: 500,
      reason: "Internal Server Error",
      durationMs: res.durationMs,
      contentType: "application/json",
      body: JSON.stringify(
        { error: { message: { lang: "en", value: res.error } } },
        null,
        2,
      ),
      sqlCount: res.sqlTrace?.length || 0,
    };
  }
  const results =
    res.exporting?.ET_ENTITYSET ||
    res.exporting?.ER_ENTITYSET ||
    Object.values(res.exporting || {}).find(Array.isArray) ||
    [];
  return {
    status: 200,
    reason: "OK",
    durationMs: res.durationMs,
    contentType: "application/json",
    body: JSON.stringify({ d: { results } }, null, 2),
    sqlCount: res.sqlTrace?.length || 0,
  };
}

export function renderGwClient({ model, gwState }) {
  const services = model?.segw || [];
  if (!services.length) {
    return `<div class="sap-panel sap-panel-pad stack">
      <strong>/IWFND/GW_CLIENT — SAP Gateway Client</strong>
      <div class="muted">No OData services (<code>MPC_EXT</code> / <code>DPC_EXT</code>) discovered in this repository.</div>
    </div>`;
  }
  const idx = gwState.serviceIdx < services.length ? gwState.serviceIdx : 0;
  gwState.serviceIdx = idx;
  const svc = services[idx];
  const baseUri = `/sap/opu/odata/sap/${svc.project}`;
  const defaultUri = `${baseUri}/${svc.entityType?.entitySet || "$metadata"}?$format=json`;
  if (!gwState.uri) gwState.uri = defaultUri;
  const res = gwState.lastResponse;

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <strong class="mono" style="font-size:14px">/IWFND/GW_CLIENT — SAP Gateway Client</strong>
          <select id="gw-service-select" class="sap-input mono">
            ${services.map((s, i) => `<option value="${i}" ${i === idx ? "selected" : ""}>${esc(s.project)} (${esc(s.dpcExt)})</option>`).join("")}
          </select>
        </div>
        <div class="row">
          <button class="sap-btn" data-gw-preset="GET|${esc(baseUri)}/$metadata">$metadata</button>
          ${svc.entityType?.entitySet ? `<button class="sap-btn" data-gw-preset="GET|${esc(baseUri)}/${esc(svc.entityType.entitySet)}?$format=json">GET ${esc(svc.entityType.entitySet)}</button>` : ""}
          ${svc.functionImport ? `<button class="sap-btn" data-gw-preset="${esc(svc.functionImport.httpMethod || "POST")}|${esc(baseUri)}/${esc(svc.functionImport.name)}">${esc(svc.functionImport.httpMethod || "POST")} ${esc(svc.functionImport.name)}</button>` : ""}
        </div>
      </div>

      <form id="gw-exec-form" class="row" style="gap:6px">
        <select id="gw-method" class="sap-input mono" style="width:90px;font-weight:700">
          ${["GET", "POST", "PUT", "DELETE"].map((m) => `<option value="${m}" ${gwState.method === m ? "selected" : ""}>${m}</option>`).join("")}
        </select>
        <input id="gw-uri" type="text" class="sap-input mono" style="flex:1" value="${esc(gwState.uri)}" />
        <button type="submit" class="sap-btn-primary">&#9654; Execute (F8)</button>
      </form>

      ${
        gwState.method !== "GET"
          ? `<label class="stack" style="gap:3px">
        <strong class="muted">HTTP Request Payload (JSON)</strong>
        <textarea id="gw-body" class="sap-input mono" rows="4" placeholder='{"Trkorr":"DEVK900101"}'>${esc(gwState.body || "")}</textarea>
      </label>`
          : ""
      }
    </div>

    ${
      res
        ? `<div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <strong>HTTP Response</strong>
          <span class="badge ${res.status < 300 ? "badge-active" : ""}" style="${res.status >= 400 ? "background:var(--error);color:#fff" : ""}">${res.status} ${esc(res.reason)}</span>
          <span class="muted mono">${esc(res.contentType)} · ${res.durationMs} ms · ${res.sqlCount || 0} SQL</span>
        </div>
      </div>
      <pre class="mono" style="background:var(--editor-bg);border:1px solid var(--border);padding:10px;border-radius:3px;max-height:420px;overflow:auto">${esc(res.body)}</pre>
    </div>`
        : ""
    }
  </div>`;
}
