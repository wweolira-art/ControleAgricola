type Equipamento = { codigo: string; tonelada: number | null; secundario: number | null };
type Periodo = { inicio: string; fim: string; indicadores: Array<number | null | undefined>; equipamentos: Equipamento[] };
type Dados = { titulo: string; meta: number; metaHora?: number; unidadeSecundaria: string; periodos: Periodo[] };

const CORES = ["#2563eb", "#0f9c83", "#7c55bb"];
const numero = (v: number | null | undefined, casas = 2) => v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const data = (s: string) => s.split("-").reverse().join("/");

/** Slide independente da largura do navegador ou da prévia do catálogo. */
export function renderizarConsumoComparativo(json: string): HTMLCanvasElement {
  const d = JSON.parse(json) as Dados;
  const periodos = d.periodos.slice(0, 3);
  const canvas = document.createElement("canvas");
  canvas.width = 1920; canvas.height = 1020;
  const c = canvas.getContext("2d")!;
  if (!c) throw new Error("Canvas indisponível.");
  c.scale(1.2, 1.2);
  const texto = (s: string, x: number, y: number, tamanho: number, cor = "#17324e", peso = 500, alinhamento: CanvasTextAlign = "left", largura?: number) => {
    c.font = `${peso} ${tamanho}px Arial, sans-serif`; c.fillStyle = cor; c.textAlign = alinhamento; c.textBaseline = "middle";
    c.fillText(s, x, y, largura);
  };
  const caixa = (x: number, y: number, w: number, h: number, fundo: string, borda = "#dbe5ef") => {
    c.beginPath(); c.roundRect(x, y, w, h, 10); c.fillStyle = fundo; c.fill(); c.strokeStyle = borda; c.lineWidth = 1; c.stroke();
  };
  const nomes = ["Semana", "Mês", "Safra acumulada"];
  c.fillStyle = "#f5f8fc"; c.fillRect(0, 0, 1600, 850);
  c.fillStyle = "#153b60"; c.fillRect(0, 0, 1600, 74);
  texto(d.titulo, 32, 37, 30, "#fff", 700);
  periodos.forEach((p, i) => {
    const x = 32 + i * 515;
    c.fillStyle = CORES[i]!; c.beginPath(); c.arc(x + 7, 103, 7, 0, 2 * Math.PI); c.fill();
    texto(`${nomes[i]} · ${data(p.inicio)} a ${data(p.fim)}`, x + 22, 103, 18, "#334e68", 600, "left", 475);
  });
  const labels = ["Toneladas / máquina / dia", d.unidadeSecundaria === "km/L" ? "Quilômetros rodados" : "Horas rodadas", "Consumo (L/t)", "Custo (R$/t)"];
  labels.forEach((label, i) => {
    const x = 32 + i * 386;
    caixa(x, 130, 370, 152, "#fff");
    texto(label, x + 15, 150, 18, "#334e68", 700, "left", 340);
    periodos.forEach((p, j) => {
      const cx = x + 65 + j * 120;
      texto(nomes[j]!, cx, 190, 15, CORES[j]!, 600, "center", 115);
      texto(numero(p.indicadores[i], i === 1 ? 0 : 2), cx, 220, 23, "#17324e", 700, "center", 112);
    });
    const semana = d.periodos[0]?.indicadores[i], mes = d.periodos[1]?.indicadores[i];
    const delta = semana != null && mes != null && mes !== 0 ? (semana / mes - 1) * 100 : null;
    texto(`Semana / mês: ${delta == null ? "—" : `${delta > 0 ? "+" : ""}${numero(delta, 1)}%`}`, x + 15, 261, 15, "#62788e", 500);
  });
  function grafico(x: number, y: number, w: number, h: number, titulo: string, campo: "tonelada" | "secundario", meta?: number) {
    caixa(x, y, w, h, "#fff");
    texto(titulo, x + 16, y + 24, 21, "#17324e", 700);
    const periodosGrafico = periodos;
    const codigos = [...new Set(periodosGrafico.flatMap(p => p.equipamentos.map(e => e.codigo)))].sort((a,b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    const mapas = periodosGrafico.map(p => new Map(p.equipamentos.map(e => [e.codigo, e[campo]])));
    const valores = mapas.flatMap(m => [...m.values()].filter((v): v is number => v != null && Number.isFinite(v) && v >= 0));
    if (!codigos.length || !valores.length) { texto("Sem dados disponíveis", x + w/2, y + h/2, 18, "#62788e", 500, "center"); return; }
    const max = Math.max(...valores, meta ?? 0, 0.01) * 1.25;
    const l = x + 85, top = y + 65, pw = w - 115, ph = h - 99, bottom = top + ph;
    for (let i = 0; i <= 4; i++) {
      const xx = l + pw * i / 4;
      c.strokeStyle = "#e1e8f0"; c.lineWidth = 1; c.beginPath(); c.moveTo(xx, top); c.lineTo(xx, bottom); c.stroke();
      texto(numero(max * i / 4, campo === "tonelada" ? 1 : 0), xx, bottom + 17, 13, "#62788e", 500, "center");
    }
    const passo = ph / codigos.length, gap = Math.min(3, passo * .06);
    const bh = Math.max(1, Math.min(15, (passo * .78 - gap * (periodosGrafico.length - 1)) / periodosGrafico.length));
    codigos.forEach((codigo, i) => {
      const centro = top + passo * (i + .5), altura = bh * periodosGrafico.length + gap * (periodosGrafico.length - 1);
      if (passo >= 12) texto(codigo, l - 12, centro, Math.min(17, passo * .7), "#334e68", 700, "right", 65);
      if (i > 0) { c.strokeStyle = "#edf2f7"; c.beginPath(); c.moveTo(x + 12, top + passo * i); c.lineTo(x + w - 12, top + passo * i); c.stroke(); }
      mapas.forEach((m, j) => {
        const v = m.get(codigo); if (v == null || !Number.isFinite(v) || v < 0) return;
        const bw = pw * v / max, yy = centro - altura / 2 + j * (bh + gap);
        c.fillStyle = CORES[j]!; c.fillRect(l, yy, bw, bh);
        if (bh >= 9) texto(numero(v), l + bw + 5, yy + bh / 2, Math.min(14, bh * .9), "#334e68", 600, "left", Math.max(1, l + pw - (l + bw + 5)));
      });
    });
    if (meta != null) {
      const xx = l + pw * meta / max;
      c.save(); c.strokeStyle = "#dc2626"; c.lineWidth = 2; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(xx, top); c.lineTo(xx, bottom); c.stroke(); c.restore();
      texto(`Meta ${numero(meta)} ${campo === "tonelada" ? "L/t" : "L/h"}`, xx, top - 12, 14, "#b91c1c", 700, "center");
    }
  }
  grafico(32, 300, 760, 390, "Consumo por tonelada (L/t)", "tonelada", d.meta);
  grafico(808, 300, 760, 390, d.unidadeSecundaria === "km/L" ? "Rendimento (km/L)" : "Consumo por hora (L/h)", "secundario", d.unidadeSecundaria === "L/h" ? d.metaHora : undefined);
  caixa(32, 710, 1536, 112, "#fff");
  texto("Equipamentos dentro da meta de L/t", 48, 731, 18, "#17324e", 700);
  periodos.forEach((p, i) => {
    const validos = p.equipamentos.filter(e => e.tonelada != null && Number.isFinite(e.tonelada) && e.tonelada >= 0);
    const dentro = validos.filter(e => e.tonelada! <= d.meta).length;
    const pct = validos.length ? dentro / validos.length * 100 : null;
    const x = 48 + i * 510;
    texto(`${nomes[i]} · ${pct == null ? "—" : `${dentro} de ${validos.length} (${numero(pct, 1)}%)`}`, x, 759, 18, CORES[i]!, 700);
    c.fillStyle = "#e2e8f0"; c.fillRect(x, 782, 460, 10);
    if (pct != null) { c.fillStyle = CORES[i]!; c.fillRect(x, 782, 460 * pct / 100, 10); }
  });
  return canvas;
}
