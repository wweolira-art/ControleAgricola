import type { IrrigacaoHorarioDia } from "../api";

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const tempo = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
const colunas = [110, 270, 110, 100, 100, 720];
const largura = colunas.reduce((total, n) => total + n, 0);
const margem = 28;

async function baixarCanvas(canvas: HTMLCanvasElement, nome: string) {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
    (result) => result ? resolve(result) : reject(new Error("Não foi possível gerar a imagem.")), "image/png",
  ));
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = nome;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function baixarImagemHorariosIrrigacao(rows: IrrigacaoHorarioDia[], dataInicio: string, dataFim: string) {
  if (!rows.length) throw new Error("Não há linhas para gerar a imagem.");
  const ordenadas = [...rows].sort((a, b) => a.data.localeCompare(b.data) || a.codEquipamento - b.codEquipamento);
  // Divide períodos extensos em imagens completas de tamanho compatível com o navegador.
  const porImagem = 100;
  const totalImagens = Math.ceil(ordenadas.length / porImagem);
  for (let pagina = 0; pagina < totalImagens; pagina++) {
    const parte = ordenadas.slice(pagina * porImagem, (pagina + 1) * porImagem);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível preparar a imagem.");
    ctx.font = "14px Arial";
    const itens: Array<{ row?: IrrigacaoHorarioDia; data?: string; altura: number; linhas?: string[] }> = [];
    let ultimoDia = "";
    for (const row of parte) {
      if (row.data !== ultimoDia) { itens.push({ data: row.data, altura: 30 }); ultimoDia = row.data; }
      const linhas = row.intervalosFaltantes;
      itens.push({ row, altura: linhas.length ? Math.max(38, Math.ceil(linhas.length / 2) * 34 + 6) : 34, linhas });
    }
    const altura = 177 + itens.reduce((sum, item) => sum + item.altura, 0) + 44;
    const escala = Math.min(2, 16384 / (largura + margem * 2), 16384 / altura);
    canvas.width = Math.ceil((largura + margem * 2) * escala);
    canvas.height = Math.ceil(altura * escala);
    ctx.scale(escala, escala);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, largura + margem * 2, altura);
    ctx.fillStyle = "#184978"; ctx.fillRect(0, 0, largura + margem * 2, 102);
    ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.font = "bold 23px Arial"; ctx.fillText("CONFERÊNCIA DE APONTAMENTOS — IRRIGAÇÃO", margem, 33);
    ctx.font = "15px Arial"; ctx.fillText(`${dataBr(dataInicio)} a ${dataBr(dataFim)}  ·  00:00 a 23:59${totalImagens > 1 ? `  ·  imagem ${pagina + 1}/${totalImagens}` : ""}`, margem, 69);
    ctx.fillStyle = "#183756"; ctx.font = "bold 14px Arial";
    const sem = rows.filter((r) => r.situacao === "Sem apontamento no dia").length;
    const faltam = rows.filter((r) => r.situacao === "Intervalo de horário faltando").length;
    const ok = rows.length - sem - faltam;
    ctx.fillText(`${sem} equipamento/dia sem apontamento  ·  ${faltam} com intervalo faltando  ·  ${ok} OK`, margem, 121);
    let y = 143;
    ctx.fillStyle = "#174675"; ctx.fillRect(margem, y, largura, 34);
    ctx.fillStyle = "#fff"; ctx.font = "bold 13px Arial";
    let x = margem;
    ["Equipamento", "Situação", "Trabalhadas", "Paradas", "Faltantes", "Intervalos sem apontamento"].forEach((titulo, i) => {
      ctx.fillText(titulo, x + 9, y + 17); x += colunas[i];
    });
    y += 34;
    itens.forEach((item, index) => {
      if (item.data) {
        ctx.fillStyle = "#dce9f7"; ctx.fillRect(margem, y, largura, item.altura);
        ctx.fillStyle = "#173f68"; ctx.font = "bold 14px Arial";
        ctx.fillText(dataBr(item.data), margem + 9, y + item.altura / 2);
      } else if (item.row) {
        const row = item.row;
        ctx.fillStyle = index % 2 ? "#fff" : "#f5f8fc";
        ctx.fillRect(margem, y, largura, item.altura);
        ctx.strokeStyle = "#d6e1ec"; ctx.beginPath(); ctx.moveTo(margem, y + item.altura); ctx.lineTo(margem + largura, y + item.altura); ctx.stroke();
        const status = row.situacao === "Apontado todo o dia" ? "✓ OK" : row.situacao;
        const valores = [String(row.codEquipamento), status, tempo(row.minutosTrabalhados), tempo(row.minutosParados), tempo(row.minutosFaltantes)];
        x = margem; ctx.font = "14px Arial";
        valores.forEach((valor, i) => {
          const semApontamento = i === 1 && row.situacao === "Sem apontamento no dia";
          const intervaloFaltando = i === 1 && row.situacao === "Intervalo de horário faltando";
          if (semApontamento || intervaloFaltando) {
            ctx.fillStyle = semApontamento ? "#d62828" : "#e5ad18";
            ctx.beginPath(); ctx.arc(x + 16, y + item.altura / 2, 6, 0, Math.PI * 2); ctx.fill();
          }
          ctx.fillStyle = i === 1 && status === "✓ OK" ? "#147d3f" : semApontamento ? "#9f1c24" : intervaloFaltando ? "#8a6000" : "#183756";
          ctx.fillText(valor, x + (semApontamento || intervaloFaltando ? 29 : 9), y + item.altura / 2, colunas[i] - (semApontamento || intervaloFaltando ? 38 : 18)); x += colunas[i];
        });
        ctx.fillStyle = "#183756";
        if (item.linhas?.length) {
          const larguraTurno = (colunas[5] - 28) / 2;
          item.linhas?.forEach((linha, i) => {
            const turnoX = x + 8 + (i % 2) * (larguraTurno + 12);
            const turnoY = y + 5 + Math.floor(i / 2) * 34;
            ctx.fillStyle = "#f2f7fc"; ctx.fillRect(turnoX, turnoY, larguraTurno, 28);
            ctx.strokeStyle = "#c6d7e8"; ctx.strokeRect(turnoX, turnoY, larguraTurno, 28);
            ctx.fillStyle = "#183756"; ctx.textAlign = "center";
            ctx.fillText(linha, turnoX + larguraTurno / 2, turnoY + 14);
          });
          ctx.textAlign = "left";
        } else ctx.fillText("—", x + 9, y + item.altura / 2);
      }
      y += item.altura;
    });
    ctx.fillStyle = "#536a82"; ctx.font = "12px Arial";
    ctx.fillText("Diferenças de até 30 minutos por intervalo são toleradas.", margem, altura - 23);
    await baixarCanvas(canvas, `irrigacao-horarios-${dataInicio}-${dataFim}${totalImagens > 1 ? `-${pagina + 1}` : ""}.png`);
  }
}
