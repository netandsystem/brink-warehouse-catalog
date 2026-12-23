(() => {
  const $ = (id) => document.getElementById(id);
  const loginPanel = $("loginPanel");
  const expiredPanel = $("expiredPanel");
  const workspace = $("workspace");
  let csrfToken = "";
  let currentPage = 1;
  let hasMore = false;
  let searchTimer;
  let productsRequest = 0;
  const selection = new Map();
  let reviewedRows = [];

  const setStatus = (message, isError = false) => {
    const status = $("status");
    status.textContent = message;
    status.classList.toggle("error", isError);
  };
  const request = async (url, options = {}) => {
    const headers = new Headers(options.headers || {});
    headers.set("Accept", "application/json");
    if (options.body) headers.set("Content-Type", "application/json");
    if (csrfToken) headers.set("X-CSRF-TOKEN", csrfToken);
    const response = await fetch(url, { ...options, headers, cache: "no-store", credentials: "same-origin" });
    if (response.status === 401 || response.status === 403) {
      if (url !== "/api/supervisor/session" && url !== "/api/supervisor/login") showExpired();
      throw new Error("session");
    }
    return response;
  };
  const resetWorkspace = () => {
    productsRequest++;
    $("sessionCedula").textContent = "";
    $("bulkInput").value = "";
    $("productRows").replaceChildren();
    $("historyRows").replaceChildren();
    selection.clear();
    updateSelection();
    clearPreview();
  };
  const showExpired = () => {
    resetWorkspace();
    loginPanel.hidden = true;
    workspace.hidden = true;
    expiredPanel.hidden = false;
    csrfToken = "";
  };
  const formatLocation = (value) => value ? `Pasillo ${value.aisle}, casilla ${value.bin}, nivel ${value.level}` : "Sin ubicación";
  const setCell = (row, label, content) => {
    const cell = document.createElement("td");
    cell.dataset.label = label;
    if (content instanceof Node) cell.append(content); else cell.textContent = content ?? "";
    row.append(cell);
    return cell;
  };

  const loadProducts = async (page = currentPage) => {
    const requestId = ++productsRequest;
    setStatus("Cargando productos…");
    const params = new URLSearchParams({ q: $("query").value.trim(), page: String(page) });
    if ($("missingOnly").checked) params.set("missing", "true");
    try {
      const response = await request("/api/supervisor/locations?" + params);
      if (!response.ok) throw new Error("load");
      const result = await response.json();
      if (requestId !== productsRequest) return;
      currentPage = result.page ?? page;
      hasMore = Boolean(result.hasMore);
      const body = $("productRows");
      body.replaceChildren();
      if (result.locationsAvailable === false) {
        $("prevPage").disabled = true;
        $("nextPage").disabled = true;
        setStatus("Las ubicaciones no están disponibles. Vuelve a intentar.", true);
        return;
      }
      for (const product of result.rows || []) {
        const row = document.createElement("tr");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = selection.has(product.sku);
        if (checkbox.checked) selection.set(product.sku, product);
        checkbox.setAttribute("aria-label", `Seleccionar ${product.sku}`);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) selection.set(product.sku, product);
          else selection.delete(product.sku);
          updateSelection();
        });
        setCell(row, "Selección", checkbox);
        setCell(row, "SKU", product.sku);
        setCell(row, "Descripción", product.description || "");
        const fields = { aisle: "Pasillo", bin: "Casilla", level: "Nivel" };
        for (const [field, label] of Object.entries(fields)) {
          const input = document.createElement("input");
          input.setAttribute("aria-label", `${product.sku} ${label}`);
          input.maxLength = 32;
          input.value = product[field] ?? "";
          setCell(row, label, input);
        }
        const add = document.createElement("button");
        add.type = "button";
        add.className = "secondary";
        add.textContent = "Añadir a revisión";
        add.addEventListener("click", () => {
          const [aisle, bin, level] = [...row.querySelectorAll("input:not([type=checkbox])")].map((input) => input.value.trim());
          queueRows([{ sku: product.sku, aisle, bin, level }]);
        });
        setCell(row, "Acción", add);
        body.append(row);
      }
      $("pageInfo").textContent = `Página ${currentPage}`;
      $("prevPage").disabled = currentPage <= 1;
      $("nextPage").disabled = !hasMore;
      setStatus(result.rows?.length ? `${result.rows.length} productos cargados.`
        : hasMore ? "Esta página no tiene coincidencias. Hay más páginas disponibles." : "No se encontraron productos.");
    } catch (error) {
      if (requestId === productsRequest && error.message !== "session")
        setStatus("No se pudieron cargar los productos. Intenta de nuevo.", true);
    }
  };

  const parseRows = () => {
    const lines = $("bulkInput").value.split(/\r?\n/).filter((line) => line.trim());
    const rows = lines.map((line) => line.split("\t").map((cell) => cell.trim()));
    if (rows.some((row) => row.length !== 4 || !row[0])) throw new Error("Cada fila debe tener un SKU y cuatro columnas en total.");
    return rows.map(([sku, aisle, bin, level]) => ({ sku, aisle, bin, level }));
  };
  const clearPreview = () => {
    reviewedRows = [];
    $("preview").replaceChildren();
    $("applyButton").disabled = true;
  };
  const updateSelection = () => {
    $("selectionCount").textContent = `${selection.size} productos seleccionados`;
    $("queueSelection").disabled = selection.size === 0;
  };
  const queueRows = (rows) => {
    try {
      const current = parseRows();
      const updated = new Set(rows.map((row) => row.sku.toUpperCase()));
      $("bulkInput").value = [...current.filter((row) => !updated.has(row.sku.toUpperCase())), ...rows]
        .map((row) => [row.sku, row.aisle, row.bin, row.level].join("\t")).join("\n");
      clearPreview();
      $("bulkInput").focus();
    } catch (error) {
      setStatus(error.message, true);
    }
  };
  const previewChanges = async () => {
    clearPreview();
    const original = $("bulkInput").value;
    let rows;
    try { rows = parseRows(); }
    catch (error) { setStatus(error.message, true); return; }
    if (!rows.length || rows.length > 500) {
      setStatus("Incluye entre 1 y 500 filas con SKU por lote.", true);
      return;
    }
    setStatus("Validando ubicaciones…");
    try {
      const response = await request("/api/supervisor/locations/preview", { method: "POST", body: JSON.stringify({ rows }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok && !Array.isArray(result.rows)) throw new Error("preview");
      if ($("bulkInput").value !== original) return;
      reviewedRows = result.rows || [];
      renderPreview(reviewedRows);
      const errors = reviewedRows.some((row) => row.error);
      const changes = reviewedRows.filter((row) => row.changed).length;
      $("applyButton").disabled = errors || changes === 0;
      setStatus(errors ? "Corrige los errores antes de aplicar." : `${changes} cambios listos para aplicar.`, errors);
    } catch (error) {
      if (error.message !== "session") setStatus("No se pudo validar. Revisa la sesión y vuelve a intentar.", true);
    }
  };
  const renderPreview = (rows) => {
    const table = document.createElement("table");
    const head = document.createElement("thead");
    const headerRow = document.createElement("tr");
    for (const title of ["SKU", "Antes", "Después", "Resultado"]) {
      const cell = document.createElement("th"); cell.textContent = title; headerRow.append(cell);
    }
    head.append(headerRow); table.append(head);
    const body = document.createElement("tbody");
    for (const item of rows) {
      const row = document.createElement("tr");
      for (const value of [item.sku, formatLocation(item.before), formatLocation(item.after), item.error || (item.changed ? "Cambiar" : "Sin cambios")]) {
        const cell = document.createElement("td"); cell.textContent = value; row.append(cell);
      }
      row.lastElementChild.className = item.error ? "bad" : "good";
      body.append(row);
    }
    table.append(body); $("preview").replaceChildren(table);
  };
  const applyChanges = async () => {
    if (!reviewedRows.length || $("applyButton").disabled) return;
    const rows = reviewedRows.filter((row) => row.changed).map((row) => ({
      sku: row.sku,
      aisle: row.after?.aisle ?? "",
      bin: row.after?.bin ?? "",
      level: row.after?.level ?? "",
      expectedVersion: row.expectedVersion
    }));
    if (!rows.length) { setStatus("No hay cambios pendientes."); return; }
    $("applyButton").disabled = true;
    setStatus("Guardando cambios…");
    try {
      const response = await request("/api/supervisor/locations/apply", { method: "POST", body: JSON.stringify({ rows }) });
      const result = await response.json().catch(() => ({}));
      if (response.status === 409) throw new Error("stale");
      if (!response.ok) throw new Error("apply");
      $("bulkInput").value = "";
      $("preview").replaceChildren();
      reviewedRows = [];
      selection.clear();
      updateSelection();
      await Promise.all([loadProducts(currentPage), loadHistory()]);
      setStatus(`${result.successCount ?? rows.length} cambios guardados.`);
    } catch (error) {
      if (error.message === "stale") setStatus("La ubicación cambió desde la revisión. Vuelve a validar las filas.", true);
      else if (error.message !== "session") setStatus("No se pudieron guardar los cambios. Valida de nuevo antes de reintentar.", true);
    }
  };

  const loadHistory = async () => {
    try {
      const response = await request("/api/supervisor/locations/history");
      if (!response.ok) throw new Error("history");
      const result = await response.json();
      if (workspace.hidden) return;
      const container = $("historyRows");
      container.replaceChildren();
      for (const item of result.rows || []) {
        const entry = document.createElement("div"); entry.className = "history-row";
        const title = document.createElement("strong"); title.textContent = item.sku;
        const content = document.createElement("span"); content.textContent = ` · ${formatLocation(item.before)} → ${formatLocation(item.after)}`;
        const detail = document.createElement("small");
        const date = item.changedAtUtc ? new Date(item.changedAtUtc).toLocaleString("es-VE") : "Fecha no disponible";
        detail.textContent = `${item.changedBy || "Cédula no disponible"} · ${date}`;
        entry.append(title, content, detail); container.append(entry);
      }
      if (!result.rows?.length) container.textContent = "Todavía no hay cambios registrados.";
    } catch (error) {
      if (error.message !== "session") $("historyRows").textContent = "No se pudo cargar el historial.";
    }
  };

  const enterWorkspace = async (cedula) => {
    loginPanel.hidden = true;
    expiredPanel.hidden = true;
    workspace.hidden = false;
    $("sessionCedula").textContent = `Cédula ${cedula}`;
    await Promise.all([loadProducts(1), loadHistory()]);
  };
  const loadSession = async () => {
    try {
      const response = await fetch("/api/supervisor/session", { cache: "no-store", credentials: "same-origin", headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("session");
      const session = await response.json();
      csrfToken = session.csrfToken || "";
      if (session.cedula) await enterWorkspace(session.cedula);
      else { workspace.hidden = true; expiredPanel.hidden = true; loginPanel.hidden = false; }
    } catch {
      workspace.hidden = true; expiredPanel.hidden = true; loginPanel.hidden = false;
      $("loginMessage").textContent = "No se pudo comprobar la sesión. Reintenta el acceso.";
    }
  };
  $("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = event.currentTarget.querySelector("button[type=submit]");
    submit.disabled = true; $("loginMessage").textContent = "";
    try {
      if (!csrfToken) await loadSession();
      const response = await request("/api/supervisor/login", { method: "POST", body: JSON.stringify({ cedula: $("cedula").value.trim(), password: $("password").value }) });
      if (response.status === 429) {
        $("loginMessage").textContent = "Demasiados intentos. Espera un minuto y vuelve a intentar.";
        return;
      }
      if (!response.ok) throw new Error("login");
      $("password").value = "";
      const sessionResponse = await fetch("/api/supervisor/session", { cache: "no-store", credentials: "same-origin", headers: { Accept: "application/json" } });
      if (!sessionResponse.ok) throw new Error("login");
      const session = await sessionResponse.json(); csrfToken = session.csrfToken || "";
      if (!session.cedula) throw new Error("login");
      await enterWorkspace(session.cedula);
    } catch {
      $("loginMessage").textContent = "No se pudo iniciar sesión. Verifica la cédula y la contraseña.";
    } finally { submit.disabled = false; }
  });
  $("logoutButton").addEventListener("click", async () => {
    try {
      const response = await request("/api/supervisor/logout", { method: "POST" });
      if (!response.ok) throw new Error("logout");
      csrfToken = "";
      $("cedula").value = "";
      $("loginMessage").textContent = "";
      resetWorkspace();
      await loadSession();
    } catch (error) {
      if (error.message !== "session") setStatus("No se pudo cerrar la sesión. Vuelve a intentar.", true);
    }
  });
  $("reauthButton").addEventListener("click", async () => {
    await loadSession();
    if (!loginPanel.hidden) $("cedula").focus();
  });
  $("selectionForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const [aisle, bin, level] = ["batchAisle", "batchBin", "batchLevel"].map((id) => $(id).value.trim());
    if (!aisle && !bin && !level) {
      setStatus("Completa al menos un campo para modificar la selección.", true);
      return;
    }
    queueRows([...selection.values()].map((product) => ({
      sku: product.sku,
      aisle: aisle || product.aisle || "",
      bin: bin || product.bin || "",
      level: level || product.level || ""
    })));
  });
  $("previewButton").addEventListener("click", previewChanges);
  $("applyButton").addEventListener("click", applyChanges);
  $("prevPage").addEventListener("click", () => { if (currentPage > 1) loadProducts(currentPage - 1); });
  $("nextPage").addEventListener("click", () => { if (hasMore) loadProducts(currentPage + 1); });
  $("query").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => loadProducts(1), 250); });
  $("missingOnly").addEventListener("change", () => loadProducts(1));
  $("bulkInput").addEventListener("input", clearPreview);
  loadSession();
})();
