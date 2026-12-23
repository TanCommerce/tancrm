import { CmsError } from "@tanstack/cms-core";
import { getProposalDraft } from "./proposal-drafts.ts";

type Proposal = Awaited<ReturnType<typeof getProposalDraft>>;
const invalid = () =>
  new CmsError("The document cannot be rendered with the configured font.", "BAD_REQUEST");

/** Render a previously authorized, issued snapshot entirely in memory. */
export async function renderProposalPdf(proposal: Proposal, fontBytes?: Uint8Array) {
  if (proposal.state === "draft" || !proposal.number || !proposal.issuedAt) {
    throw new CmsError("Only issued proposals can be printed.", "CONFLICT");
  }
  if (fontBytes && (!fontBytes.length || fontBytes.byteLength > 10_000_000)) {
    throw invalid();
  }
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  try {
    if (fontBytes) {
      const { default: fontkit } = await import("@pdf-lib/fontkit");
      pdf.registerFontkit(fontkit);
    }
    const font = fontBytes
      ? await pdf.embedFont(fontBytes, { subset: true })
      : await pdf.embedFont(StandardFonts.Helvetica);
    const characters = new Set(font.getCharacterSet());
    const pages = { count: 0 };
    let page = pdf.addPage([595, 842]);
    let y = 790;
    pages.count++;
    function writeLine(value: string, size: number) {
      if (y < 52) {
        if (pages.count >= 100) {
          throw invalid();
        }
        page = pdf.addPage([595, 842]);
        pages.count++;
        y = 790;
      }
      if (value) {
        page.drawText(value, { x: 48, y, size, font, color: rgb(0.1, 0.14, 0.2) });
      }
      y -= size + 5;
    }
    function paragraph(text: string, size = 11) {
      for (const raw of text.replaceAll(/\r\n?/g, "\n").replaceAll("	", " ").split("\n")) {
        let line = "";
        for (const char of raw) {
          if (!characters.has(char.codePointAt(0)!)) {
            throw invalid();
          }
          if (line && font.widthOfTextAtSize(line + char, size) > 499) {
            writeLine(line, size);
            line = "";
          }
          line += char;
        }
        writeLine(line, size);
      }
    }
    pdf.setTitle("Proposal " + proposal.number);
    paragraph("Proposal " + proposal.number, 18);
    paragraph(proposal.title, 15);
    paragraph("Issued " + proposal.issuedAt.slice(0, 10));
    paragraph("");
    paragraph(proposal.content);
    paragraph("");
    for (const line of proposal.total.lines) {
      paragraph(
        `${line.label}  ${line.quantity} x ${line.unitMinor}  |  Net ${line.netMinor}  |  Tax ${line.taxMinor}`,
      );
    }
    paragraph(`Subtotal ${proposal.total.subtotalMinor}`);
    paragraph(
      `Discounts ${proposal.total.lineDiscountMinor + proposal.total.invoiceDiscountMinor}`,
    );
    paragraph(`Tax ${proposal.total.taxMinor + proposal.total.shippingTaxMinor}`);
    paragraph(`Shipping ${proposal.total.shippingMinor}`);
    paragraph(`Total ${proposal.total.currency} ${proposal.total.totalMinor} minor units`, 13);
    return await pdf.save();
  } catch (error) {
    if (error instanceof CmsError) {
      throw error;
    }
    throw invalid();
  }
}

export async function getProposalPdf(
  site: string,
  id: string,
  options: {
    enabled: boolean;
    resolveFont?: () => Uint8Array | undefined | Promise<Uint8Array | undefined>;
  },
) {
  if (!options.enabled) {
    throw new CmsError("Document PDF generation is disabled.", "NOT_CONFIGURED");
  }
  const proposal = await getProposalDraft(site, id, true);
  if (proposal.state === "draft" || !proposal.number) {
    throw new CmsError("Only issued proposals can be printed.", "CONFLICT");
  }
  const bytes = await renderProposalPdf(proposal, await options.resolveFont?.());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return { filename: proposal.number + ".pdf", base64: btoa(binary) };
}
