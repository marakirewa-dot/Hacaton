// Only the editable draft goes into the chat, never the source file.
const decoder = new TextDecoder();
const max = 6 * 1024 * 1024;
const named = (element, tag) => Array.from(element.getElementsByTagNameNS('*', tag));

// Read the XML parts that can contain visible text, without unpacking media or macros.
export async function office(bytes, word) {
  const view = new DataView(bytes.buffer);
  const u16 = i => view.getUint16(i, true), u32 = i => view.getUint32(i, true);
  let end = bytes.length - 22;
  while (end > 0 && u32(end) !== 0x06054b50) end--;
  if (!end || u16(end+10) > 4000) throw Error();
  const parts = new Map();
  let budget = 12 * 1024 * 1024, i = u32(end+16);
  for (let n = 0; n < u16(end+10); n++) {
    if (u32(i) !== 0x02014b50) throw Error();
    const name = decoder.decode(bytes.subarray(i+46, i+46+u16(i+28)));
    const offset = u32(i+42), size = u32(i+20), method = u16(i+10);
    i += 46 + u16(i+28) + u16(i+30) + u16(i+32);
    if (word ? name !== 'word/document.xml' : !/^xl\/(sharedStrings|worksheets\/sheet[1-3])\.xml$/.test(name)) continue;
    if (parts.has(name) || u32(offset) !== 0x04034b50 || ![0,8].includes(method)) throw Error();
    const start = offset + 30 + u16(offset+26) + u16(offset+28);
    let stream = new Blob([bytes.subarray(start, start+size)]).stream();
    if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    const chunks = [];
    for await (const chunk of stream) {
      budget -= chunk.length;
      if (budget < 0) throw Error();
      chunks.push(chunk);
    }
    const xml = await new Blob(chunks).text();
    if (/<!DOCTYPE/i.test(xml)) throw Error();
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error();
    parts.set(name, doc);
  }
  if (word) return named(parts.get('word/document.xml'), 'p').map(p => p.textContent).join('\n');
  const strings = parts.has('xl/sharedStrings.xml') ? named(parts.get('xl/sharedStrings.xml'), 'si').map(s => s.textContent) : [];
  const rows = [];
  for (let page = 1; page <= 3; page++) {
    const sheet = parts.get('xl/worksheets/sheet' + page + '.xml');
    if (!sheet) continue;
    for (const row of named(sheet, 'row').slice(0, 250)) {
      rows.push(named(row, 'c').map(c => {
        const value = named(c, 'v')[0]?.textContent || '';
        return c.getAttribute('t') === 's' ? strings[Number(value)] : value || named(c, 't')[0]?.textContent;
      }).join(' '));
    }
  }
  return rows.join('\n');
}
async function pdf(bytes) {
  const lib = await import('/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const job = lib.getDocument({data:bytes, isEvalSupported:false, useWasm:false, disableFontFace:true});
  try {
    const doc = await job.promise;
    let result = '';
    for (let n = 1; n <= Math.min(doc.numPages, 8) && result.length <= 1800; n++) {
      const page = await doc.getPage(n);
      result += (await page.getTextContent()).items.map(item => item.str).join(' ') + '\n';
      page.cleanup();
    }
    return result;
  } finally { await job.destroy(); }
}
export async function readDocument(file) {
  if (!file.size || file.size > max) throw Error();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = file.name.split('.').pop().toLowerCase();
  let text;
  if (['txt','csv','log','md','json'].includes(ext)) text = decoder.decode(bytes);
  else if (['xlsx','docx'].includes(ext)) text = await office(bytes, ext === 'docx');
  else if (ext === 'pdf') text = await pdf(bytes);
  else throw Error();
  return text.replace(/[ \t]+/g,' ').replace(/[\r\n]+/g,'\n').trim().slice(0,1801);
}
