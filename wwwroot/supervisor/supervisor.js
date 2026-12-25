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
  const fields = [["warehouse", "Almacén"], ["aisle", "Pasillo"], ["bin", "Casilla"], ["level", "Nivel"]];
  const formatLocation = (value) => value?.aisle ? `Almacén ${value.warehouse || "—"}, pasillo ${value.aisle}, casilla ${value.bin}, nivel ${value.level}` : "Sin ubicación";
  const dialog = $("locationDialog");
  let visible = [];
  let batchMode = false;
  let undoRows = [];
  let saving = false;
  let sessionGeneration = 0;

  function resetWorkspace() {
    productsRequest++;
    sessionGeneration++;
    clearTimeout(searchTimer);
    selection.clear();
    visible = [];
    batchMode = false;
    undoRows = [];
    dialog.close();
    $("notice").hidden = true;
    $("sessionCedula").textContent = "";
    $("productRows").replaceChildren();
    $("historyRows").replaceChildren();
    updateSelection();
  }

  function showExpired() {
    resetWorkspace();
    loginPanel.hidden = true;
    workspace.hidden = true;
    expiredPanel.hidden = false;
    csrfToken = "";
  }

  function button(text, className = "secondary", type = "button") {
    const result = document.createElement("button");
    result.type = type;
    result.className = className;
    result.textContent = text;
    return result;
  }

  function productTitle(product) {
    const title = document.createElement("span");
    const sku = document.createElement("small");
    sku.className = "sku";
    sku.textContent = `SKU ${product.sku}`;
    title.append(sku, product.description || product.sku);
    return title;
  }

  function icon(path) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("ui-icon");
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shape.setAttribute("d", path);
    svg.append(shape);
    return svg;
  }

  const icons = {
    batch: "M3 6l2 2 4-5M12 6h9M3 15l2 2 4-5M12 15h9",
    excel: "M14 2H5v20h14V7zM14 2v6h5M9 12l6 6m0-6-6 6",
    edit: "M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4",
    arrow: "M9 6l6 6-6 6"
  };

  $("openExcel").prepend(icon(icons.excel));

  function updateSelection() {
    $("selectionBar").hidden = !batchMode;
    $("selectPageLabel").hidden = !batchMode || !visible.length;
    $("batchMode").setAttribute("aria-pressed", String(batchMode));
    $("batchMode").replaceChildren();
    if (!batchMode) $("batchMode").append(icon(icons.batch));
    $("batchMode").append(batchMode ? "Cancelar selección" : "Edición masiva");
    $("openExcel").hidden = batchMode;
    $("selectionCount").textContent = selection.size === 1 ? "1 producto seleccionado" : `${selection.size} productos seleccionados`;
    $("openBatch").disabled = !selection.size;
    $("selectPage").checked = !!visible.length && visible.every(product => selection.has(product.sku));
    $("selectPage").indeterminate = !$("selectPage").checked && visible.some(product => selection.has(product.sku));
  }

  function productButton(product, container) {
    const row = button("", "product-button");
    row.append(productTitle(product));
    const route = document.createElement("span");
    route.className = "route";
    if (product.aisle) {
      for (const [index, [key, label]] of fields.entries()) {
        if (index > 0) route.append(icon(icons.arrow));
        const value = document.createElement("span");
        const caption = document.createElement("small");
        caption.textContent = label;
        const text = document.createElement("strong");
        text.textContent = product[key] ?? "—";
        value.append(caption, text);
        route.append(value);
      }
    } else {
      route.classList.add("unassigned");
      route.textContent = "Sin ubicación";
    }
    const action = document.createElement("span");
    action.className = "row-action";
    row.append(route, action);
    const updateButton = () => {
      const selected = selection.has(product.sku);
      const actionLabel = batchMode ? (selected ? "Seleccionado" : "Seleccionar") : "Editar";
      action.replaceChildren();
      if (batchMode) action.textContent = selected ? "✓ Seleccionado" : "Seleccionar";
      else action.append(icon(icons.edit));
      if (batchMode) row.setAttribute("aria-pressed", String(selected));
      row.setAttribute("aria-label", `${actionLabel} SKU ${product.sku}, ${product.description || ""}. ${formatLocation(product)}`);
    };
    updateButton();
    row.onclick = () => {
      if (saving) return;
      if (batchMode) {
        if (selection.has(product.sku)) selection.delete(product.sku);
        else if (selection.size === 500) {
          setStatus("Puedes seleccionar hasta 500 productos por lote.", true);
          return;
        } else selection.set(product.sku, product);
        updateButton();
        updateSelection();
        return;
      }
      const openEditor = $("productRows").querySelector("form");
      if (openEditor) openEditor.closest(".product-row").querySelector(".product-button").hidden = false;
      openEditor?.remove();
      row.hidden = true;
      const form = makeEditor([product]);
      container.append(form);
      form.querySelector("input").focus();
    };
    return row;
  }

  function renderProducts() {
    const rows = visible.map(product => {
      const container = document.createElement("div");
      container.className = "product-row";
      container.append(productButton(product, container));
      return container;
    });
    $("productRows").replaceChildren(...rows);
    updateSelection();
  }

  async function loadProducts(page = currentPage) {
    const requestId = ++productsRequest;
    const params = new URLSearchParams({ q: $("query").value.trim(), page: String(page) });
    if ($("missingOnly").checked) params.set("missing", "true");
    $("prevPage").disabled = $("nextPage").disabled = true;
    setStatus("Cargando productos…");
    try {
      const response = await request("/api/supervisor/locations?" + params);
      if (!response.ok) throw new Error("load");
      const result = await response.json();
      if (requestId !== productsRequest) return;
      currentPage = result.page ?? page;
      hasMore = Boolean(result.hasMore);
      visible = result.locationsAvailable === false ? [] : result.rows || [];
      for (const product of visible) {
        if (selection.has(product.sku)) selection.set(product.sku, product);
      }
      renderProducts();
      $("pageInfo").textContent = `Página ${currentPage}`;
      if (result.locationsAvailable === false) {
        setStatus("Las ubicaciones no están disponibles. Vuelve a intentar.", true);
        return;
      }
      $("prevPage").disabled = currentPage <= 1;
      $("nextPage").disabled = !hasMore;
      setStatus(visible.length ? `${visible.length} ${visible.length === 1 ? "producto" : "productos"}`
        : hasMore ? "Sin coincidencias en esta página. Hay más páginas disponibles." : "No se encontraron productos.");
    } catch (error) {
      if (requestId !== productsRequest || error.message === "session") return;
      setStatus("No se pudieron cargar los productos. Intenta de nuevo.", true);
      $("prevPage").disabled = currentPage <= 1;
      $("nextPage").disabled = !hasMore;
    }
  }

  const locationInput = (sku, values, version) => ({ sku, ...values, expectedVersion: version ?? null });

  function makeEditor(products, batch = false) {
    const form = document.createElement("form");
    form.className = "location-editor";
    if (batch) {
      const help = document.createElement("p");
      help.textContent = "Deja en blanco los campos que quieras conservar. Si un producto no tiene ubicación, completa los cuatro campos.";
      form.append(help);
    } else form.append(productTitle(products[0]));

    const inputs = document.createElement("div");
    inputs.className = "location-fields";
    for (const [key, caption] of fields) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.name = key;
      input.id = `location-input-${key}`;
      label.htmlFor = input.id;
      input.maxLength = 32;
      input.autocomplete = "off";
      input.value = batch ? "" : products[0][key] ?? "";
      input.setAttribute("inputmode", key === "aisle" ? "text" : "numeric");
      if (key === "aisle") input.setAttribute("autocapitalize", "characters");
      input.setAttribute("role", "combobox");
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-expanded", "false");
      input.setAttribute("aria-controls", `location-options-${key}`);
      const wrapper = document.createElement("div");
      wrapper.className = "location-select";
      const toggle = button("Mostrar opciones", "location-toggle");
      toggle.setAttribute("aria-label", `Mostrar opciones de ${caption.toLowerCase()}`);
      toggle.setAttribute("tabindex", "-1");
      toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
      const list = document.createElement("div");
      list.id = `location-options-${key}`;
      list.className = "location-options";
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", `Opciones de ${caption.toLowerCase()}`);
      list.hidden = true;
      let activeIndex = -1;
      let matches = [];
      let showingAll = false;

      function closeList() {
        list.hidden = true;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
        activeIndex = -1;
      }

      function renderList() {
        matches = locationOptions[key].filter(value => showingAll || value.toLowerCase().includes(input.value.trim().toLowerCase()));
        list.replaceChildren();
        if (!matches.length) {
          const empty = document.createElement("p");
          empty.className = "location-no-results";
          empty.textContent = "Sin resultados";
          list.append(empty);
        }
        matches.forEach((value, index) => {
          const option = document.createElement("div");
          option.id = `${list.id}-${index}`;
          option.setAttribute("role", "option");
          option.setAttribute("aria-selected", String(value === input.value));
          option.textContent = value;
          option.addEventListener("pointerdown", event => {
            event.preventDefault();
            choose(value);
          });
          list.append(option);
        });
      }

      function openList(all = false) {
        for (const other of form.querySelectorAll(".location-options:not([hidden])")) {
          if (other !== list) other.dispatchEvent(new Event("closeoptions"));
        }
        showingAll = all;
        activeIndex = -1;
        renderList();
        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
      }

      function choose(value) {
        input.value = value;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        closeList();
        input.focus({ preventScroll: true });
      }

      list.addEventListener("closeoptions", closeList);
      input.addEventListener("input", () => openList(false));
      input.addEventListener("click", () => { if (list.hidden) openList(true); });
      input.addEventListener("blur", event => {
        if (!wrapper.contains(event.relatedTarget)) closeList();
      });
      toggle.addEventListener("click", () => {
        if (list.hidden) {
          input.focus({ preventScroll: true });
          openList(true);
        } else {
          closeList();
          input.focus({ preventScroll: true });
        }
      });
      input.addEventListener("keydown", event => {
        if (event.key === "Escape" && !list.hidden) {
          event.preventDefault();
          event.stopPropagation();
          closeList();
          return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (list.hidden) openList(true);
          if (!matches.length) return;
          activeIndex = Math.max(0, Math.min(matches.length - 1,
            activeIndex + (event.key === "ArrowDown" ? 1 : -1)));
          const active = list.children[activeIndex];
          input.setAttribute("aria-activedescendant", active.id);
          for (const option of list.children) option.classList.remove("active");
          active.classList.add("active");
          active.scrollIntoView({ block: "nearest" });
        } else if (event.key === "Enter" && !list.hidden && activeIndex >= 0) {
          event.preventDefault();
          choose(matches[activeIndex]);
        } else if (event.key === "Tab") closeList();
      });
      wrapper.append(input, toggle, list);
      label.textContent = caption;
      const field = document.createElement("div");
      field.append(label, wrapper);
      inputs.append(field);
    }
    const feedback = document.createElement("p");
    feedback.className = "form-feedback";
    feedback.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "form-actions";
    const cancel = button("Cancelar");
    const save = button(batch ? `Guardar en ${products.length}` : "Guardar", "primary", "submit");
    actions.append(cancel, save);
    form.append(inputs, feedback, actions);
    const close = () => {
      if (saving) return;
      if (batch) dialog.close();
      else {
        const rowButton = form.previousElementSibling;
        form.remove();
        rowButton.hidden = false;
        rowButton.focus();
      }
    };
    cancel.onclick = close;
    form.onkeydown = event => {
      if (event.key === "Escape" && !batch) close();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving) return;
      const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, key === "aisle" ? value.trim().toUpperCase() : value.trim()]));
      const invalid = fields.find(([key]) => values[key] &&
        !locationOptions[key].includes(values[key]));
      if (invalid) {
        feedback.textContent = `Selecciona una opción válida para ${invalid[1].toLowerCase()}.`;
        return;
      }
      if (batch && !Object.values(values).some(Boolean)) {
        feedback.textContent = "Completa al menos un campo.";
        return;
      }
      const rows = products.map(product => locationInput(product.sku, Object.fromEntries(fields.map(([key]) => [
        key, batch ? (values[key] || product[key] || "") : values[key]
      ])), product.version));
      const incomplete = rows.find(row => {
        const filled = fields.filter(([key]) => row[key]).length;
        return filled !== 4 && (batch || filled !== 0);
      });
      if (incomplete) {
        feedback.textContent = `Completa almacén, pasillo, casilla y nivel del SKU ${incomplete.sku}.`;
        return;
      }
      if (!batch && !products[0].aisle && fields.every(([key]) => !values[key])) {
        feedback.textContent = "El producto ya está sin ubicación.";
        return;
      }
      const invalidRow = rows.find(row => fields.some(([key]) => row[key] && !locationOptions[key].includes(row[key])));
      if (invalidRow) { feedback.textContent = `Selecciona valores válidos para el SKU ${invalidRow.sku}.`; return; }
      await saveLocations(rows, feedback, save, "save");
    };
    return form;
  }

  async function saveLocations(rows, feedback, control, operation) {
    if (saving) return;
    saving = true;
    const generation = sessionGeneration;
    control.disabled = true;
    feedback.textContent = operation === "undo" ? "Deshaciendo…" : "Guardando…";
    try {
      const response = await request("/api/supervisor/locations/apply", { method: "POST", body: JSON.stringify({ rows }) });
      const result = await response.json().catch(() => ({}));
      if (generation !== sessionGeneration) return;
      if (response.status === 409) {
        if (operation === "undo") {
          undoRows = [];
          feedback.textContent = "No se pudo deshacer. Al menos una ubicación cambió después del guardado.";
        } else feedback.textContent = "Al menos una ubicación cambió. Cancela y vuelve a cargar para editarla.";
        if (operation === "undo") await Promise.all([loadProducts(), loadHistory()]);
        return;
      }
      if (!response.ok) throw new Error(result.error || "No se pudieron guardar los cambios. Vuelve a intentar.");
      if (result.successCount) undoRows = operation === "undo" ? [] : result.undoRows ?? [];
      const count = result.successCount;
      $("noticeText").textContent = operation === "undo" ? "Cambios deshechos."
        : count ? (count === 1 ? "Ubicación guardada." : `${count} ubicaciones guardadas.`) : "No hubo cambios.";
      $("notice").hidden = false;
      dialog.close();
      selection.clear();
      batchMode = false;
      updateSelection();
      await Promise.all([loadProducts(), loadHistory()]);
      if (generation !== sessionGeneration) return;
      const target = visible.findIndex(product => product.sku === rows[0].sku);
      ($("productRows").children[target]?.querySelector("button") ?? $("query")).focus({ preventScroll: true });
    } catch (error) {
      if (generation === sessionGeneration && error.message !== "session") feedback.textContent = error.message;
    } finally {
      saving = false;
      control.disabled = false;
      $("undoButton").hidden = !undoRows.length;
    }
  }

  function showDialog(title, content) {
    $("dialogTitle").textContent = title;
    $("dialogContent").replaceChildren(content);
    dialog.showModal();
  }

  $("batchMode").onclick = () => {
    if (saving) return;
    batchMode = !batchMode;
    selection.clear();
    renderProducts();
  };
  $("selectPage").onchange = () => {
    const checked = $("selectPage").checked;
    const newCount = selection.size + visible.filter(product => !selection.has(product.sku)).length;
    if (checked && newCount > 500) {
      setStatus("Puedes seleccionar hasta 500 productos por lote.", true);
    } else {
      for (const product of visible) {
        if (checked) selection.set(product.sku, product);
        else selection.delete(product.sku);
      }
    }
    renderProducts();
  };
  $("openBatch").onclick = () => {
    const products = [...selection.values()];
    if (saving || !products.length) return;
    const title = products.length === 1 ? "Asignar a 1 producto" : `Asignar a ${products.length} productos`;
    showDialog(title, makeEditor(products, true));
  };
  $("closeDialog").onclick = () => { if (!saving) dialog.close(); };
  dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  $("undoButton").onclick = () => {
    if (undoRows.length) saveLocations(undoRows, $("noticeText"), $("undoButton"), "undo");
  };
  $("dismissNotice").onclick = () => {
    if (!saving) $("notice").hidden = true;
  };

  $("openExcel").onclick = () => {
    if (saving) return;
    showDialog("Importar Excel", $("excelTemplate").content.cloneNode(true));
    const file = $("excelFile");
    const paste = $("excelPaste");
    const feedback = $("excelStatus");
    const errors = $("excelErrors");
    const submit = $("importButton");
    let rows = [];
    let revision = 0;
    const resetImport = () => {
      rows = [];
      errors.replaceChildren();
      errors.hidden = true;
      submit.disabled = true;
    };
    async function prepare(read, requireHeader) {
      const attempt = ++revision;
      resetImport();
      feedback.textContent = "Validando filas…";
      const current = () => attempt === revision && dialog.open && file.isConnected;
      try {
        const entries = await read();
        if (!current()) return;
        const inputs = parseLocationRows(entries, requireHeader);
        const response = await request("/api/supervisor/locations/preview", {
          method: "POST", body: JSON.stringify({ rows: inputs })
        });
        if (!response.ok) throw new Error("No se pudieron validar los SKU. Vuelve a intentar.");
        const result = await response.json();
        if (!current()) return;
        const invalid = result.rows.filter(row => row.error);
        for (const row of invalid) {
          const item = document.createElement("li");
          item.textContent = `SKU ${row.sku} — ${row.error}`;
          errors.append(item);
        }
        if (invalid.length) {
          errors.hidden = false;
          feedback.textContent = "Corrige las filas indicadas y vuelve a cargarlas.";
          return;
        }
        rows = result.rows.filter(row => row.changed).map(row => locationInput(row.sku, row.after, row.expectedVersion));
        submit.disabled = !rows.length;
        feedback.textContent = rows.length ? `${rows.length} ${rows.length === 1 ? "ubicación se actualizará" : "ubicaciones se actualizarán"}.` : "El archivo no contiene cambios.";
      } catch (error) {
        if (current()) feedback.textContent = error.message;
      }
    }
    file.onchange = () => {
      if (saving) return;
      paste.value = "";
      prepare(() => readLocationWorkbook(file.files[0]), true);
    };
    paste.oninput = () => {
      if (saving) return;
      file.value = "";
      prepare(() => paste.value.split(/\r?\n/).map(line => line.split("\t")), false);
    };
    submit.onclick = async () => {
      file.disabled = paste.disabled = true;
      try { await saveLocations(rows, feedback, submit, "import"); }
      finally { file.disabled = paste.disabled = false; }
    };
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
    if (saving) return;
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
  $("prevPage").onclick = () => { if (!saving && currentPage > 1) loadProducts(currentPage - 1); };
  $("nextPage").onclick = () => { if (!saving && hasMore) loadProducts(currentPage + 1); };
  $("query").oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { if (!saving) loadProducts(1); }, 250);
  };
  $("missingOnly").onchange = () => { if (!saving) loadProducts(1); };
  loadSession();
})();
