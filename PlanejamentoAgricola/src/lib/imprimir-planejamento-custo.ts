/** Imprime somente o visual, preservando os filtros e as linhas expandidas. */
export async function imprimirPlanejamentoCusto(visual: HTMLElement) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", "Impressão de Planejamento e Custo");
  Object.assign(iframe.style, { position: "fixed", width: "1px", height: "1px", border: "0", left: "-10000px", top: "0" });
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument, win = iframe.contentWindow;
  if (!doc || !win) { iframe.remove(); throw new Error("Não foi possível preparar a impressão."); }
  doc.documentElement.setAttribute("data-theme", document.documentElement.getAttribute("data-theme") ?? "light");
  const base = doc.createElement("base"); base.href = document.baseURI; doc.head.appendChild(base);
  const cssCarregado: Promise<void>[] = [];
  for (const node of document.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')) {
    const clone = node.cloneNode(true) as HTMLLinkElement | HTMLStyleElement;
    if (clone instanceof HTMLLinkElement) cssCarregado.push(new Promise((resolve) => { clone.onload = () => resolve(); clone.onerror = () => resolve(); }));
    doc.head.appendChild(clone);
  }
  const style = doc.createElement("style");
  style.textContent = `
    @page { size: A4 landscape; margin: 8mm; }
    html, body { margin: 0; padding: 0; background: white; height: auto; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .orc-dashboard { display: grid !important; grid-template-columns: 200px minmax(0,1fr) !important; width: 100%; min-height: 0; margin: 0; break-inside: auto; }
    .orc-dashboard.is-filters-collapsed { grid-template-columns: 42px minmax(0,1fr) !important; }
    .orc-dashboard-main, .orc-dashboard-content { min-width: 0; overflow: visible !important; }
    .orc-dashboard-table-wrap { overflow: visible !important; max-height: none !important; }
    .orc-dashboard-table { width: 100%; table-layout: auto; }
    .orc-dashboard-table thead { display: table-header-group; }
    .orc-dashboard-table tr { break-inside: avoid; page-break-inside: avoid; }
    .orc-dashboard-kpis { grid-template-columns: repeat(5, minmax(0,1fr)) !important; }
    .orc-dashboard-filters { overflow: visible; }
    .orc-dashboard-filter-toggle, .orc-dashboard-area-button, .no-print { display: none !important; }
    .orc-dashboard-table-heading h3 { color: #0a1f3d !important; background: #fff !important; }
  `;
  doc.head.appendChild(style);
  const clone = visual.cloneNode(true) as HTMLElement;
  const originais = visual.querySelectorAll("select");
  clone.querySelectorAll("select").forEach((select, index) => {
    const original = originais[index];
    if (!original) return;
    for (const option of select.options) option.selected = [...original.selectedOptions].some((item) => item.value === option.value);
  });
  const campos = visual.querySelectorAll("input");
  clone.querySelectorAll("input").forEach((input, index) => {
    const original = campos[index]; if (!original) return;
    input.setAttribute("value", original.value);
    if (original.checked) input.setAttribute("checked", ""); else input.removeAttribute("checked");
  });
  const appOriginal = visual.closest(".app");
  const app = doc.createElement("div");
  if (appOriginal) app.className = appOriginal.className;
  app.style.display = "block";
  if (visual.closest(".cost-planning-hub")) {
    const hub = doc.createElement("div"); hub.className = "cost-planning-hub"; hub.appendChild(clone); app.appendChild(hub);
  } else app.appendChild(clone);
  doc.body.appendChild(app);
  const limpar = () => iframe.remove();
  try {
    await Promise.all(cssCarregado);
    await doc.fonts.ready;
    win.addEventListener("afterprint", limpar, { once: true });
    win.focus(); win.print();
    window.setTimeout(limpar, 60_000);
  } catch (error) { limpar(); throw error; }
}
