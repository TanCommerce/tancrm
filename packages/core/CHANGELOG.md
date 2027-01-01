# tancrm

## 0.1.3

### Patch Changes

- adfca13: Verify an existing installation upgrade and restore through the CMS host using the packed release candidate.

## 0.1.1

### Patch Changes

- b6d86d5: Add package-specific installation and usage guides to the npm package archives.

## 0.1.0

### Minor Changes

- de04c40: Support separate CSV row and source identity columns, retaining conflicting evidence for authorized review and preserving replay compatibility.
- 6e2f2d0: Enforce independent switches for CSV import, tasks, proposals, invoices, private proposal PDFs and transaction ledgers.
- f9c17bd: Support private, independently revisioned custom fields on proposals, invoices and receipts in staff workflows.
- e717793: Add the private CRM workflows and optional staff interface, including contact management, proposals, invoices, native enquiries and subscriber reconciliation.
- 7238a97: Allow staff to issue a single linked invoice from an accepted proposal using its verified pricing snapshot. Show the invoice number in the contact proposal workflow.
- 619a44b: Add opt-in native store synchronization with verified identity binding, resumable scans and order history.
- 744a9e6: Add opt-in store invoice issuance and retain linked order lifecycle and refund history.
- 7ca72dd: Add revisioned store product and coupon tag mappings and opt-in address copying.
- 4e80026: Add per-store customer and order-count segment conditions with verified identity matching.
- 146cf50: Reconcile host-verified store captures and refunds into linked invoice ledgers with currency checks, immutable evidence and replay protection.
