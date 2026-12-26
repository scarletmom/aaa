export function downloadFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Safari reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const pad = (n) => String(n).padStart(2, "0");

/** "posts" → "posts-2026-12-26.csv", with today's local date. */
export function datedName(base, extension) {
  const now = new Date();
  return `${base}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.${extension}`;
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (header, records) => [header, ...records].map((record) => record.map(csvCell).join(",")).join("\r\n");

// The byte order mark makes Excel read the file as UTF-8; Import CSV skips it.
export const downloadCsv = (base, header, records) => downloadFile(datedName(base, "csv"), `\uFEFF${toCsv(header, records)}`, "text/csv;charset=utf-8");

