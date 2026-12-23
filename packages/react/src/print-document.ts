/** Open a print-only view using text nodes for all private document content. */
export function printDocument(title: string, lines: Array<string>) {
  const popup = window.open("", "_blank");
  if (!popup) {
    throw new Error("The print window was blocked.");
  }
  popup.opener = null;
  const doc = popup.document;
  doc.title = title;
  const style = doc.createElement("style");
  style.textContent =
    "body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:2rem}p{white-space:pre-wrap;overflow-wrap:anywhere}@page{margin:18mm}";
  doc.head.append(style);
  const heading = doc.createElement("h1");
  heading.textContent = title;
  doc.body.append(heading);
  for (const line of lines) {
    const paragraph = doc.createElement("p");
    paragraph.textContent = line;
    doc.body.append(paragraph);
  }
  popup.focus();
  popup.print();
}
export function downloadPdf(filename: string, base64: string) {
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
