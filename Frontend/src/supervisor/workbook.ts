// Read the first worksheet locally so the file itself never leaves the browser.
export async function readLocationWorkbook(file: File | undefined) {
  const invalid = () => new Error("No se pudo leer la primera hoja. Usa la plantilla .xlsx o pega las filas desde Excel.");
  if (!file || !file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Selecciona un archivo .xlsx.");
  if (file.size > 3_000_000) throw new Error("El archivo supera 3 MB. Divide el contenido en lotes o pega las filas.");
  try {
    const bytes = await file.arrayBuffer();
    const zip = new DataView(bytes);
    const u16 = (offset: number) => zip.getUint16(offset, true);
    const u32 = (offset: number) => zip.getUint32(offset, true);
    const decoder = new TextDecoder();
    let end = bytes.byteLength - 22;
    while (end >= 0 && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.byteLength)) end--;
    if (end < 0) throw invalid();
    let directory = u32(end + 16);
    const entries = new Map<string, {offset: number; size: number; method: number}>();
    for (let remaining = u16(end + 10); remaining > 0; remaining--) {
      if (u32(directory) !== 0x02014b50) throw invalid();
      const nameLength = u16(directory + 28);
      const name = decoder.decode(bytes.slice(directory + 46, directory + 46 + nameLength));
      entries.set(name, { offset: u32(directory + 42), size: u32(directory + 20), method: u16(directory + 10) });
      directory += 46 + nameLength + u16(directory + 30) + u16(directory + 32);
    }

    async function readXml(path: string) {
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
    if (!relationship || !relationship.getAttribute("Type")?.endsWith("/worksheet")) throw invalid();
    const target = relationship.getAttribute("Target");
    if (!target) throw invalid();
    const worksheet = await readXml(target.startsWith("/") ? target.slice(1) : "xl/" + target);
    const readText = (node: Element) => [...node.querySelectorAll("t")].map(text => text.textContent).join("");
    const strings = entries.has("xl/sharedStrings.xml")
      ? [...(await readXml("xl/sharedStrings.xml")).querySelectorAll("si")].map(readText) : [];
    return Array.from(worksheet.querySelectorAll("sheetData row"), row => {
      const values: string[] = [];
      for (const cell of row.querySelectorAll("c")) {
        if (cell.querySelector("f")) throw new Error("La hoja contiene fórmulas. Copia y pega solo los valores.");
        const column = cell.getAttribute("r")?.replace(/\d/g, "");
        const raw = cell.querySelector("v")?.textContent ?? "";
        const type = cell.getAttribute("t");
        const value = type === "s" ? strings[Number(raw)] : type === "inlineStr" ? readText(cell) : raw;
        if (value === undefined || type === "e") throw invalid();
        if (!value.trim()) continue;
        if (!column || !/^[A-Z]{1,3}$/.test(column)) throw invalid();
        const index = [...column].reduce((number, letter) => number * 26 + letter.charCodeAt(0) - 64, 0) - 1;
        if (index >= 16384) throw invalid();
        while (values.length <= index) values.push("");
        values[index] = value;
      }
      return values;
    });
  } catch (error) {
    if (error instanceof Error && (error.message === "La hoja contiene fórmulas. Copia y pega solo los valores."
      || error.message === "Usa únicamente las cinco columnas de la plantilla.")) throw error;
    throw invalid();
  }
}
