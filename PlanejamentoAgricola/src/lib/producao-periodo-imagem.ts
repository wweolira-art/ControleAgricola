import { periodosProducaoEquipamento, type calcularProducaoEquipamento } from "./producao-equipamento-periodo";

type Linha = ReturnType<typeof calcularProducaoEquipamento>[number];
const nomes = { colhedora: "COLHEDORAS", trator: "TRATORES", caminhao: "CAMINHÕES" } as const;
const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const numero = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function imagem(caminho: string) {
  const img = new Image(); img.src = `${import.meta.env.BASE_URL}${caminho}`;
  try { await img.decode(); } catch { throw new Error("Não foi possível carregar as imagens do cabeçalho."); }
  return img;
}

export async function baixarImagemProducaoPeriodo(rows: Linha[], referencia: string, truncado: boolean) {
  if (!rows.length) throw new Error("Não há produção para gerar a imagem.");
  const [logo, foto] = await Promise.all([imagem("elejota-agro-logo.png"), imagem("indicadores/ctt-colheita-cabecalho.png")]);
  const periodo = periodosProducaoEquipamento(referencia);
  const grupos = (["colhedora", "trator", "caminhao"] as const).map((categoria) => ({ categoria, rows: rows.filter((row) => row.categoria === categoria) })).filter((grupo) => grupo.rows.length);
  const largura = 1000, alturaLinha = 30, cabecalho = 105, topoTabela = truncado ? 224 : 200;
  const altura = topoTabela + (1 + grupos.reduce((sum, grupo) => sum + 1 + grupo.rows.length, 0)) * alturaLinha + 32;
  const escala = Math.min(2, 16384 / largura, 16384 / altura, Math.sqrt(64_000_000 / (largura * altura)));
  if (escala < 0.5) throw new Error("O quadro é grande demais para uma única imagem.");
  const canvas = document.createElement("canvas"); canvas.width = Math.ceil(largura * escala); canvas.height = Math.ceil(altura * escala);
  const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Não foi possível preparar a imagem.");
  ctx.scale(escala, escala); ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, largura, altura);
  ctx.fillStyle = "#0c2a4d"; ctx.fillRect(0, 0, largura, cabecalho);
  const larguraFoto = 285, fotoX = largura - larguraFoto;
  const origemAltura = Math.min(foto.naturalHeight, foto.naturalWidth * cabecalho / larguraFoto);
  const origemY = Math.max(0, Math.min(foto.naturalHeight - origemAltura, foto.naturalHeight * 0.53 - origemAltura / 2));
  ctx.drawImage(foto, 0, origemY, foto.naturalWidth, origemAltura, fotoX, 0, larguraFoto, cabecalho);
  const degrade = ctx.createLinearGradient(fotoX, 0, fotoX + 120, 0); degrade.addColorStop(0, "#0c2a4d"); degrade.addColorStop(1, "rgba(12,42,77,0)"); ctx.fillStyle = degrade; ctx.fillRect(fotoX, 0, 120, cabecalho);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(28, 18, 150, 60);
  const fator = Math.min(138 / logo.naturalWidth, 48 / logo.naturalHeight), w = logo.naturalWidth * fator, h = logo.naturalHeight * fator;
  ctx.drawImage(logo, 28 + (150 - w) / 2, 18 + (60 - h) / 2, w, h);
  ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.font = "700 23px Arial"; ctx.fillText("PRODUÇÃO POR EQUIPAMENTO", 198, 38);
  ctx.font = "14px Arial"; ctx.fillText(`Referência: ${dataBr(referencia)} · Produção em toneladas`, 198, 66);
  ctx.fillStyle = "#12355c"; ctx.font = "14px Arial";
  ctx.fillText(`Dia: ${dataBr(periodo.ontem)}   |   Semana: ${dataBr(periodo.semanaInicio)} a ${dataBr(periodo.hoje)}`, 28, 128);
  ctx.fillText(`Mês: ${dataBr(periodo.mesInicio)} a ${dataBr(periodo.hoje)}   |   Safra: ${dataBr(periodo.safraInicio)} a ${dataBr(periodo.hoje)}`, 28, 151);
  ctx.fillText("Categorias separadas: a mesma cana pode aparecer em mais de uma etapa.", 28, 174);
  if (truncado) { ctx.fillStyle = "#b45309"; ctx.fillText("Dados parciais: os valores podem estar incompletos.", 28, 197); }
  const larguras = [240, 175, 175, 175, 175], titulos = ["Equipamento", "Dia — ontem", "Semana", "Mês", "Acumulado — safra"];
  let y = topoTabela;
  const desenhar = (values: string[], fundo: string, cor: string, negrito = false) => {
    let x = 28;
    values.forEach((value, index) => {
      const width = larguras[index]; ctx.fillStyle = fundo; ctx.fillRect(x, y, width, alturaLinha); ctx.strokeStyle = "#c5d4e6"; ctx.strokeRect(x, y, width, alturaLinha);
      ctx.fillStyle = cor; ctx.font = `${negrito ? "700" : "500"} 14px Arial`; ctx.textAlign = index ? "right" : "left"; ctx.textBaseline = "middle";
      ctx.fillText(value, index ? x + width - 10 : x + 10, y + alturaLinha / 2, width - 20); x += width;
    });
    y += alturaLinha;
  };
  desenhar(titulos, "#174675", "#ffffff", true);
  for (const grupo of grupos) {
    desenhar([nomes[grupo.categoria], "", "", "", ""], "#dcebf8", "#12355c", true);
    grupo.rows.forEach((row, index) => desenhar([row.equipamento, numero(row.dia), numero(row.semana), numero(row.mes), numero(row.acumulado)], index % 2 ? "#f3f8fd" : "#ffffff", "#12355c"));
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Não foi possível gerar o PNG.")), "image/png"));
  const url = URL.createObjectURL(blob), link = document.createElement("a"); link.href = url; link.download = `producao-por-periodo-${referencia}.png`;
  document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
