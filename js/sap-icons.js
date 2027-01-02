/**
 * Crisp 14x14 Monochromatic SAP GUI 8.00 (Quartz / Fiori) SVG Icons.
 * Replaces generic emojis with authentic SAP Workbench iconography.
 */
const SVG_PATHS = {
  check: '<polyline points="3 8 6.5 11.5 13 4.5" stroke-width="1.8"/>',
  back: '<path d="M12 8H4M7.5 4.5L4 8l3.5 3.5" stroke-width="1.7"/>',
  exit: '<path d="M8 12V4M4.5 7.5L8 4l3.5 3.5" stroke-width="1.7"/>',
  cancel: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke-width="1.7"/>',
  display:
    '<circle cx="5.2" cy="8.5" r="2.3"/><circle cx="10.8" cy="8.5" r="2.3"/><path d="M7.5 8.5h1M2.5 7.5l1.2-2.5M13.5 7.5l-1.2-2.5"/>',
  change: '<path d="M10.8 2.8l2.4 2.4-7.6 7.6H3.2v-2.4z"/>',
  execute:
    '<circle cx="8" cy="8" r="5.6"/><polygon points="6.8,5.4 11,8 6.8,10.6" fill="currentColor" stroke="none"/>',
  activate: '<path d="M9 2L4.5 8.5H8L7 14l4.5-6.5H8L9 2z"/>',
  syntax:
    '<circle cx="8" cy="8" r="5.6"/><polyline points="5.5 8.2 7.2 9.9 10.7 6.3"/>',
  whereUsed: '<circle cx="6.8" cy="6.8" r="4"/><path d="M10 10l3.2 3.2"/>',
  find: '<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2l3 3"/>',
  unitTest:
    '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><polyline points="5 8 7.2 10.2 11 6"/>',
  table:
    '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1"/><path d="M2.2 6h11.6M6.5 6v7.2M10.5 6v7.2"/>',
  folder: '<path d="M2 4.2h4l1.3 1.4H14v6.6H2z"/>',
  folderOpen:
    '<path d="M2 4.2h4l1.3 1.4H14v1.8H3.4L2 12.2z"/><path d="M2 12.2l1.4-4.8h11l-1.4 4.8z"/>',
  clas: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6h11M6 6v7.5"/>',
  intf: '<circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="2"/>',
  prog: '<path d="M3.2 2.2h6.8l2.8 2.8v8.8H3.2z"/><path d="M5.2 7.5h5.6M5.2 10h4"/>',
  method: '<polygon points="8,2.5 13,5.2 13,10.8 8,13.5 3,10.8 3,5.2"/>',
  star: '<polygon points="8,2.2 9.8,5.8 13.8,6.3 10.9,9.1 11.6,13.1 8,11.2 4.4,13.1 5.1,9.1 2.2,6.3 6.2,5.8"/>',
  tcode:
    '<rect x="2.4" y="3" width="11.2" height="10" rx="1.2"/><path d="M2.4 6h11.2M5 9h3.5"/>',
  refresh: '<path d="M12.5 8A4.5 4.5 0 1 1 11 4.6M12.5 2.5v2.8H9.7"/>',
  hierarchy:
    '<rect x="6" y="2" width="4" height="3"/><rect x="2" y="10.5" width="4" height="3"/><rect x="10" y="10.5" width="4" height="3"/><path d="M8 5v2.8M4 10.5V7.8h8v2.7"/>',
  save: '<path d="M3 2.5h8.2l1.8 1.8v9.2H3z"/><rect x="5.2" y="2.5" width="5" height="3.5"/><rect x="5" y="8.8" width="6" height="4.7"/>',
};

export function sapIcon(name, cls = "") {
  const body = SVG_PATHS[name] || SVG_PATHS.tcode;
  return `<svg class="sap-svg ${cls}" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
