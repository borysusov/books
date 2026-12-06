// Writes a placeholder Print PDF as hand-written PDF syntax: no dependency, and never committed (CI
// rejects any PDF in git). Each page is a size in mm and flat RGB rectangles, positioned in mm from
// the page's top-left corner.

export type Rect = { x: number; y: number; w: number; h: number; rgb: [number, number, number] };
export type PdfPage = { w: number; h: number; rects: Rect[]; rotate?: number };

const pt = (mm: number) => ((mm / 25.4) * 72).toFixed(3);

export function printPdf(pages: PdfPage[]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body); // the new object's number
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(''); // the page tree, filled in below
  const kids = pages.map((p) => {
    const ops = p.rects
      .map(
        ({ x, y, w, h, rgb }) =>
          `${rgb.map((c) => (c / 255).toFixed(4)).join(' ')} rg ${pt(x)} ${pt(p.h - y - h)} ${pt(w)} ${pt(h)} re f`,
      )
      .join('\n');
    add(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`);
    return add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(p.w)} ${pt(p.h)}] /Rotate ${p.rotate ?? 0} /Contents ${objects.length} 0 R >>`,
    );
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map((n) => `${n} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
