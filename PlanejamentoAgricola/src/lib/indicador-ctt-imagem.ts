const MAX_LADO = 16384;
const MAX_PIXELS = 64_000_000;

type Celula = { texto: string; corFundo: string; corTexto: string; numero: boolean };
type Quadro = { linhas: Celula[][]; larguras: number[] };

function textoCelula(celula: HTMLTableCellElement) {
  const input = celula.querySelector("input");
  return (input ? input.value : celula.textContent ?? "").replace(/\s+/g, " ").trim();
}

function montarQuadro(tabela: HTMLTableElement, ctx: CanvasRenderingContext2D): Quadro {
  const linhas = Array.from(tabela.rows, (linha) => Array.from(linha.cells, (celula) => {
    const cabecalho = linha.parentElement?.tagName === "THEAD";
    const meta = celula.classList.contains("indicador-ctt-meta");
    const ok = celula.classList.contains("indicador-ctt-tom--ok");
    const ruim = celula.classList.contains("indicador-ctt-tom--bad");
    const estilo = getComputedStyle(celula);
    const corCalculada = estilo.backgroundColor;
    const corFundo = cabecalho ? (meta ? "#0c2a4d" : "#e8f1fb") : meta ? "#d6e6f7" : celula.tagName === "TH" ? "#f4f8fc" : corCalculada && corCalculada !== "rgba(0, 0, 0, 0)" && corCalculada !== "transparent" ? corCalculada : "#ffffff";
    return { texto:textoCelula(celula), corFundo, corTexto: cabecalho && meta ? "#ffffff" : ok ? "#15803d" : ruim ? "#b91c1c" : "#12355c", numero:celula.classList.contains("num") };
  }));
  const colunas = Math.max(0, ...linhas.map(linha => linha.length));
  ctx.font = "600 14px Arial, sans-serif";
  const larguras = Array.from({length:colunas}, (_, coluna) => Math.max(coluna === 0 ? 240 : 76, ...linhas.map(linha => ctx.measureText(linha[coluna]?.texto ?? "").width + 24)));
  return {linhas, larguras};
}

async function carregarImagem(caminho: string, descricao: string) {
  const imagem = new Image();
  imagem.src = `${import.meta.env.BASE_URL}${caminho}`;
  try { await imagem.decode(); } catch { throw new Error(`Não foi possível carregar ${descricao} para gerar a imagem.`); }
  return imagem;
}

export async function baixarImagemIndicadorCtt(root: HTMLElement, inicio: string | null, fim: string | null) {
  const tabelas = Array.from(root.querySelectorAll<HTMLTableElement>(".indicador-ctt-table"));
  if (!tabelas.length) throw new Error("Não há quadros para gerar a imagem.");
  const [logo, colheita] = await Promise.all([
    carregarImagem("elejota-agro-logo.png", "o logotipo"),
    carregarImagem("indicadores/ctt-colheita-cabecalho.png", "a imagem de colheita"),
  ]);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível preparar a imagem.");
  const quadros = tabelas.map(tabela => montarQuadro(tabela, ctx));
  const padding = 28, cabecalho = 105, alturaLinha = 30, intervalo = 24;
  const largura = Math.ceil(Math.max(650, ...quadros.map(q => q.larguras.reduce((a,b) => a+b, 0))) + padding * 2);
  const altura = Math.ceil(cabecalho + padding + quadros.reduce((total,q) => total + q.linhas.length * alturaLinha + intervalo,0));
  const escala = Math.min(2, MAX_LADO / largura, MAX_LADO / altura, Math.sqrt(MAX_PIXELS / (largura * altura)));
  if (escala < 0.5) throw new Error("O quadro é grande demais para uma única imagem. Reduza o período ou os equipamentos.");
  canvas.width = Math.ceil(largura * escala); canvas.height = Math.ceil(altura * escala);
  ctx.scale(escala,escala); ctx.fillStyle = "#ffffff"; ctx.fillRect(0,0,largura,altura);
  ctx.fillStyle = "#0c2a4d"; ctx.fillRect(0,0,largura,cabecalho);
  const larguraFoto = Math.min(290, largura * 0.4);
  const origemAltura = Math.min(colheita.naturalHeight, colheita.naturalWidth * cabecalho / larguraFoto);
  const origemY = Math.max(0, Math.min(colheita.naturalHeight - origemAltura, colheita.naturalHeight * 0.53 - origemAltura / 2));
  const fotoX = largura - larguraFoto;
  ctx.drawImage(colheita, 0, origemY, colheita.naturalWidth, origemAltura, fotoX, 0, larguraFoto, cabecalho);
  const degradê = ctx.createLinearGradient(fotoX, 0, fotoX + larguraFoto * 0.4, 0);
  degradê.addColorStop(0, "#0c2a4d"); degradê.addColorStop(1, "rgba(12,42,77,0)");
  ctx.fillStyle = degradê; ctx.fillRect(fotoX, 0, larguraFoto * 0.4, cabecalho);
  const larguraLogo = 150, alturaLogo = 60;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(padding,18,larguraLogo,alturaLogo);
  const proporcao = Math.min((larguraLogo-12)/logo.naturalWidth,(alturaLogo-12)/logo.naturalHeight);
  const w = logo.naturalWidth*proporcao, h = logo.naturalHeight*proporcao;
  ctx.drawImage(logo,padding+(larguraLogo-w)/2,18+(alturaLogo-h)/2,w,h);
  ctx.fillStyle = "#ffffff"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.font = "700 24px Arial, sans-serif"; ctx.fillText("INDICADOR CTT",padding+larguraLogo+22,38);
  const formatar = (data: string | null) => data?.match(/^\d{4}-\d{2}-\d{2}/)?.[0].split("-").reverse().join("/") ?? "—";
  ctx.font = "14px Arial, sans-serif"; ctx.fillText(`Período: ${formatar(inicio)} a ${formatar(fim)}`,padding+larguraLogo+22,66);
  let y = cabecalho + padding;
  for (const quadro of quadros) {
    for (const linha of quadro.linhas) {
      let x = padding;
      linha.forEach((celula, index) => {
        const larguraCelula = quadro.larguras[index];
        ctx.fillStyle = celula.corFundo; ctx.fillRect(x,y,larguraCelula,alturaLinha);
        ctx.strokeStyle = "#c5d4e6"; ctx.lineWidth = 1; ctx.strokeRect(x,y,larguraCelula,alturaLinha);
        ctx.fillStyle = celula.corTexto; ctx.font = "600 14px Arial, sans-serif"; ctx.textBaseline = "middle"; ctx.textAlign = celula.numero ? "right" : "left";
        ctx.fillText(celula.texto,celula.numero ? x+larguraCelula-10 : x+10,y+alturaLinha/2,larguraCelula-20);
        x += larguraCelula;
      });
      y += alturaLinha;
    }
    y += intervalo;
  }
  const blob = await new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Não foi possível gerar o arquivo PNG.")),"image/png"));
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = `indicador-ctt-${inicio || "inicio"}-${fim || "fim"}.png`;
  document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url),1000);
}
