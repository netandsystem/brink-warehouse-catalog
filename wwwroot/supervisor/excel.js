// Read the first worksheet locally so the file itself never leaves the browser.
async function readLocationWorkbook(file) {
  const invalid = () => new Error("No se pudo leer la primera hoja. Usa la plantilla .xlsx o pega las filas desde Excel.");
  if (!file || !file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Selecciona un archivo .xlsx.");
  if (file.size > 3_000_000) throw new Error("El archivo supera 3 MB. Divide el contenido en lotes o pega las filas.");
  try {
    const bytes = await file.arrayBuffer();
    const zip = new DataView(bytes);
    const u16 = offset => zip.getUint16(offset, true);
    const u32 = offset => zip.getUint32(offset, true);
    const decoder = new TextDecoder();
    let end = bytes.byteLength - 22;
    while (end >= 0 && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.byteLength)) end--;
    if (end < 0) throw invalid();
    let directory = u32(end + 16);
    const entries = new Map();
    for (let remaining = u16(end + 10); remaining > 0; remaining--) {
      if (u32(directory) !== 0x02014b50) throw invalid();
      const nameLength = u16(directory + 28);
      const name = decoder.decode(bytes.slice(directory + 46, directory + 46 + nameLength));
      entries.set(name, { offset: u32(directory + 42), size: u32(directory + 20), method: u16(directory + 10) });
      directory += 46 + nameLength + u16(directory + 30) + u16(directory + 32);
    }

    async function readXml(path) {
      const entry = entries.get(path);
      if (!entry || u32(entry.offset) !== 0x04034b50) throw invalid();
      const start = entry.offset + 30 + u16(entry.offset + 26) + u16(entry.offset + 28);
      if (start + entry.size > bytes.byteLength) throw invalid();
      let stream = new Blob([bytes.slice(start, start + entry.size)]).stream();
      if (entry.method === 8) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
      else if (entry.method !== 0) throw invalid();
      const reader = stream.getReader();
      const chunks = [];
      let length = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > 5_000_000) throw invalid();
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
      }
      const doc = new DOMParser().parseFromString(await new Blob(chunks).text(), "application/xml");
      if (doc.doctype || doc.querySelector("parsererror")) throw invalid();
      return doc;
    }

    const workbook = await readXml("xl/workbook.xml");
    const relationships = await readXml("xl/_rels/workbook.xml.rels");
    const firstSheet = workbook.querySelector("sheet");
    const relationshipId = firstSheet?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id")
      ?? firstSheet?.getAttribute("r:id");
    const relationship = [...relationships.querySelectorAll("Relationship")].find(item => item.getAttribute("Id") === relationshipId);
    if (!relationship?.getAttribute("Type")?.endsWith("/worksheet")) throw invalid();
    const target = relationship.getAttribute("Target");
    const worksheet = await readXml(target.startsWith("/") ? target.slice(1) : "xl/" + target);
    const readText = node => [...node.querySelectorAll("t")].map(text => text.textContent).join("");
    const strings = entries.has("xl/sharedStrings.xml")
      ? [...(await readXml("xl/sharedStrings.xml")).querySelectorAll("si")].map(readText) : [];
    return Array.from(worksheet.querySelectorAll("sheetData row"), row => {
      const values = ["", "", "", "", ""];
      for (const cell of row.querySelectorAll("c")) {
        if (cell.querySelector("f")) throw new Error("La hoja contiene fórmulas. Copia y pega solo los valores.");
        const column = cell.getAttribute("r")?.replace(/\d/g, "");
        const raw = cell.querySelector("v")?.textContent ?? "";
        const type = cell.getAttribute("t");
        const value = type === "s" ? strings[Number(raw)] : type === "inlineStr" ? readText(cell) : raw;
        if (value === undefined || type === "e") throw invalid();
        if (!value.trim()) continue;
        if (!/^[A-E]$/.test(column)) throw new Error("Usa únicamente las cinco columnas de la plantilla.");
        values[column.charCodeAt(0) - 65] = value;
      }
      return values;
    });
  } catch (error) {
    if (error.message === "La hoja contiene fórmulas. Copia y pega solo los valores."
      || error.message === "Usa únicamente las cinco columnas de la plantilla.") throw error;
    throw invalid();
  }
}

function parseLocationRows(entries, requireHeader) {
  const rows = entries.map((cells, index) => ({
    cells: cells.map(cell => cell.trim()),
    number: index + 1
  })).filter(row => row.cells.some(Boolean));
  const hasHeader = rows[0]?.cells.map(cell => cell.toLowerCase()).join("|") === "sku|almacén|pasillo|casilla|nivel" || rows[0]?.cells.map(cell => cell.toLowerCase()).join("|") === "sku|almacen|pasillo|casilla|nivel";
  if (hasHeader) rows.shift();
  else if (requireHeader) throw new Error("Usa los encabezados SKU, Almacén, Pasillo, Casilla y Nivel en ese orden.");
  if (!rows.length || rows.length > 500) throw new Error("Incluye entre 1 y 500 filas con SKU.");
  const seen = new Set();
  return rows.map(({ cells, number }) => {
    const [sku, warehouse, rawAisle, bin, level] = cells;
    const aisle = rawAisle?.toUpperCase();
    const filled = [warehouse, aisle, bin, level].filter(Boolean).length;
    const invalidOption = [
      ["Almacén", warehouse, locationOptions.warehouse],
      ["Pasillo", aisle, locationOptions.aisle],
      ["Casilla", bin, locationOptions.bin],
      ["Nivel", level, locationOptions.level]
    ].find(([, value, options]) => value && !options.includes(value));
    if (invalidOption) {
      throw new Error(`Fila ${number}: ${invalidOption[0].toLowerCase()} no está entre las opciones permitidas.`);
    }
    if (!sku || cells.length !== 5 || sku.length > 80 || (filled !== 0 && filled !== 4) || cells.slice(1).some(cell => cell.length > 32)) {
      throw new Error(`Fila ${number}: indica un SKU y completa los cuatro campos de ubicación o déjalos todos vacíos.`);
    }
    if (seen.has(sku.toUpperCase())) throw new Error(`Fila ${number}: el SKU ${sku} está repetido.`);
    seen.add(sku.toUpperCase());
    return { sku, warehouse, aisle, bin, level };
  });
}
