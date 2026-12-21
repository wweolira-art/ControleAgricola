type Equipamento = { codigo: string; tonelada: number | null; secundario: number | null };
type Periodo = { inicio: string; fim: string; indicadores: Array<number | null | undefined>; equipamentos: Equipamento[] };
type Dados = { titulo: string; meta: number; metaHora?: number; unidadeSecundaria: string; periodos: Periodo[] };

const CORES = ["#2563eb", "#0f9c83", "#7c55bb"];
const numero = (v: number | null | undefined, casas = 2) => v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const data = (s: string) => s.split("-").reverse().join("/");

/** Compara os períodos em uma tabela de equipamentos, com a mesma composição dos cards. */
export function renderizarConsumoComparativo(json: string): HTMLCanvasElement {
  const d = JSON.parse(json) as Dados;
  const periodos = d.periodos.slice(0, 3);
  const nomes = ["Semana", "Mês", "Safra acumulada"];
  const codigos = [...new Set(periodos.flatMap(p => p.equipamentos.map(e => e.codigo)))]
    .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  const mapas = periodos.map(p => new Map(p.equipamentos.map(e => [e.codigo, e])));
  const inicioTabela = 328, linhaH = 34, fimTabela = inicioTabela + 91 + Math.max(codigos.length, 1) * linhaH + 46;
  const altura = Math.max(850, fimTabela + 135);
  const canvas = document.createElement("canvas");
  const escala = Math.min(1.5, 4096 / altura);
  canvas.width = Math.round(1600 * escala); canvas.height = Math.round(altura * escala);
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas indisponível.");
  c.scale(escala, escala);
  const texto = (s: string, x: number, y: number, tamanho: number, cor = "#17324e", peso = 500, alinhamento: CanvasTextAlign = "left", largura?: number) => {
    c.font = `${peso} ${tamanho}px Arial, sans-serif`; c.fillStyle = cor; c.textAlign = alinhamento; c.textBaseline = "middle";
    if (largura) c.fillText(s, x, y, largura); else c.fillText(s, x, y);
  };
  const caixa = (x: number, y: number, w: number, h: number, fundo: string, borda = "#d6dfe7", raio = 10) => {
    c.beginPath(); c.roundRect(x, y, w, h, raio); c.fillStyle = fundo; c.fill(); c.strokeStyle = borda; c.lineWidth = 1.4; c.stroke();
  };
  const linha = (x: number, y: number, x2: number, y2: number, cor = "#d6dfe7") => {
    c.strokeStyle = cor; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke();
  };
  const curta = (s: string) => { const p = s.split("-"); return p.length === 3 ? `${p[2]}/${p[1]}` : data(s); };
  const valido = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v >= 0;
  const safra = periodos[2]?.inicio.split("-")[0];
  const titulo = d.titulo.startsWith("TRATORES") ? "TRATORES AGRÍCOLAS" : d.titulo;
  const ano = safra && Number.isFinite(Number(safra)) ? Number(safra) : null;
  c.fillStyle = "#eef2f6"; c.fillRect(0, 0, 1600, altura);
  caixa(16, 14, 1568, 91, "#153852", "#153852", 12);
  texto(titulo, 39, 44, 29, "#fff", 700, "left", 1500);
  texto(`Desempenho operacional${ano ? ` | Safra ${String(ano).slice(-2)}/${String(ano + 1).slice(-2)}` : ""}`, 39, 82, 17, "#dcebf7");
  periodos.forEach((p, i) => {
    const x = 32 + i * 510;
    texto(nomes[i]!, x, 130, 19, CORES[i]!, 700);
    texto(`${curta(p.inicio)} a ${curta(p.fim)}`, x, 155, 17, "#526a80");
  });
  const labels = ["Ton/máq./dia", d.unidadeSecundaria === "km/L" ? "Quilômetros rodados" : "Horas rodadas", "Consumo (L/t)", "Custo (R$/t)"];
  labels.forEach((label, i) => {
    const x = 16 + i * 393;
    caixa(x, 173, 386, 140, "#fff");
    texto(label, x + 16, 195, 18, "#334e68", 700);
    texto(numero(periodos[0]?.indicadores[i], i === 1 ? 0 : 2), x + 16, 224, 27, CORES[0]!, 700);
    texto("Semana", x + 16, 247, 15, "#526a80");
    linha(x + 16, 261, x + 370, 261);
    for (let j = 1; j < periodos.length; j++) {
      const xx = x + 16 + (j - 1) * 170;
      texto(j === 1 ? "Mês" : "Safra", xx, 276, 15, CORES[j]!, 600);
      texto(numero(periodos[j]?.indicadores[i], i === 1 ? 0 : 2), xx, 296, 21, "#17324e", 700);
    }
  });
  const alturaTabela = fimTabela - inicioTabela;
  caixa(16, inicioTabela, 1568, alturaTabela, "#fff");
  texto("Desempenho individual dos equipamentos", 34, inicioTabela + 25, 22, "#17324e", 700);
  const x0 = 32, y0 = inicioTabela + 45, largura = 1536, frota = 160;
  const grupo = (largura - frota) / 2, cel = grupo / 3;
  caixa(x0, y0, largura, 65, "#153852", "#153852", 6);
  texto("Frota", x0 + frota / 2, y0 + 33, 19, "#fff", 700, "center");
  const unidades = ["Consumo (L/t)", d.unidadeSecundaria === "km/L" ? "Rendimento (km/L)" : "Consumo (L/h)"];
  unidades.forEach((u, g) => {
    const x = x0 + frota + g * grupo;
    texto(u, x + grupo / 2, y0 + 17, 20, "#fff", 700, "center");
    periodos.forEach((_, j) => {
      caixa(x + j * cel + 7, y0 + 34, cel - 14, 25, CORES[j]!, CORES[j]!, 4);
      texto(j === 2 ? "Safra" : nomes[j]!, x + (j + .5) * cel, y0 + 47, 16, "#fff", 700, "center");
    });
  });
  const yLinhas = y0 + 65;
  if (!codigos.length) texto("Sem dados disponíveis", x0 + largura / 2, yLinhas + 17, 18, "#526a80", 500, "center");
  codigos.forEach((codigo, i) => {
    const y = yLinhas + i * linhaH;
    c.fillStyle = i % 2 ? "#fff" : "#eaf0f5"; c.fillRect(x0, y, largura, linhaH);
    texto(codigo, x0 + frota / 2, y + linhaH / 2, 19, "#17324e", 700, "center", frota - 12);
    [0, 1].forEach(g => {
      const meta = g === 0 ? d.meta : d.metaHora;
      periodos.forEach((_, j) => {
        const v = mapas[j]?.get(codigo)?.[g === 0 ? "tonelada" : "secundario"];
        const x = x0 + frota + g * grupo + j * cel;
        if (valido(v)) {
          const acima = meta != null && v > meta && !(g === 1 && d.unidadeSecundaria === "km/L");
          const cor = acima ? "#ef4444" : CORES[j]!;
          c.globalAlpha = .17; c.fillStyle = cor;
          const proporcao = meta && meta > 0 ? Math.min(1, v / meta) : 1;
          c.fillRect(x + 10, y + 6, (cel - 20) * proporcao, linhaH - 12); c.globalAlpha = 1;
          texto(numero(v), x + cel / 2, y + linhaH / 2, 18, acima ? "#b91c1c" : "#17324e", 600, "center");
        } else texto("—", x + cel / 2, y + linhaH / 2, 18, "#526a80", 500, "center");
      });
    });
  });
  linha(x0 + frota + grupo, y0, x0 + frota + grupo, yLinhas + Math.max(codigos.length, 1) * linhaH);
  const notaY = yLinhas + Math.max(codigos.length, 1) * linhaH + 22;
  texto(`Meta: ${numero(d.meta)} L/t${d.metaHora != null ? ` | ${numero(d.metaHora)} L/h` : ""}`, 35, notaY, 16, "#526a80");
  texto("Vermelho: acima da meta", 1560, notaY, 16, "#b91c1c", 600, "right");
  const rodapeY = fimTabela + 14;
  caixa(16, rodapeY, 1568, 105, "#fff");
  texto("Equipamentos dentro da meta de L/t", 34, rodapeY + 19, 19, "#17324e", 700);
  periodos.forEach((p, i) => {
    const validos = p.equipamentos.filter(e => valido(e.tonelada));
    const dentro = validos.filter(e => e.tonelada! <= d.meta).length;
    const pct = validos.length ? dentro / validos.length * 100 : null;
    const x = 35 + i * 510;
    texto(nomes[i]!, x, rodapeY + 40, 16, CORES[i]!, 600);
    texto(pct == null ? "—" : `${numero(pct, 0)}%`, x, rodapeY + 60, 21, CORES[i]!, 700);
    texto(`${dentro} de ${validos.length} equipamentos`, x, rodapeY + 79, 14, "#526a80");
    c.fillStyle = "#dce4ed"; c.fillRect(x, rodapeY + 90, 480, 5);
    if (pct != null) { c.fillStyle = CORES[i]!; c.fillRect(x, rodapeY + 90, 480 * pct / 100, 5); }
  });
  return canvas;
}
