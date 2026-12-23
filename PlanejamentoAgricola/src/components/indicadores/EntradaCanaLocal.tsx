import { useMemo, useState } from "react";
import type { ColheitaCaminhaoRow, ColheitaMaquinaRow } from "../../api";
import { CopyableKpis, CopyableVisual } from "../CopyVisualButton";
import { LineChart } from "./RelatorioDesempenhoColheita";

const fmt = (value: number | null) => value == null ? "—" : value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/** Visão local não atribui uma categoria de equipamento sem o cadastro Oracle. */
export function EntradaCanaLocal({ rows, caminhoes, inicio, fim, situacaoTags }: { rows: ColheitaMaquinaRow[]; caminhoes: ColheitaCaminhaoRow[] | null | "erro"; inicio: string; fim: string; situacaoTags: "consultando" | "atualizadas" | "indisponiveis" }) {
  const [maquina, setMaquina] = useState("");
  const resumo = useMemo(() => {
    const maquinas = new Map<string, { maquina: string; equipamento: string; registros: number; peso: number }>();
    const porDia = new Map<string, number>();
    let total = 0;
    for (const row of rows) {
      const nome = String(row.maquina ?? "Não informada");
      const equipamento = row.codEquipamento == null ? "—" : String(row.codEquipamento);
      const chave = JSON.stringify([nome, equipamento]);
      const grupo = maquinas.get(chave) ?? { maquina: nome, equipamento, registros: 0, peso: 0 };
      const peso = row.peso ?? 0;
      grupo.registros++;
      grupo.peso += peso;
      total += peso;
      maquinas.set(chave, grupo);
      const dia = row.dataColheita?.slice(0, 10);
      if (dia) porDia.set(dia, (porDia.get(dia) ?? 0) + peso);
    }
    const dias: string[] = [];
    const primeiro = Date.parse(inicio + "T00:00:00Z"), ultimo = Date.parse(fim + "T00:00:00Z");
    for (let t = primeiro; Number.isFinite(t) && t <= ultimo; t += 86400000) dias.push(new Date(t).toISOString().slice(0, 10));
    return { total, dias, porDia, maquinas: [...maquinas.values()].sort((a, b) => a.maquina.localeCompare(b.maquina, "pt-BR", { numeric: true })) };
  }, [rows, inicio, fim]);
  const resumoCaminhoes = useMemo(() => {
    const itens = new Map<string, { caminhao: string; viagens: number; peso: number }>();
    const porDia = new Map<string, number>();
    for (const row of Array.isArray(caminhoes) ? caminhoes : []) {
      const caminhao = row.caminhao == null ? "Não informado" : String(row.caminhao);
      const item = itens.get(caminhao) ?? { caminhao, viagens: 0, peso: 0 };
      item.viagens++;
      item.peso += row.pesoLiquido ?? 0;
      itens.set(caminhao, item);
      const dia = row.data?.slice(0, 10);
      if (dia) porDia.set(dia, (porDia.get(dia) ?? 0) + 1);
    }
    return { itens: [...itens.values()].sort((a, b) => a.caminhao.localeCompare(b.caminhao, "pt-BR", { numeric: true })), porDia };
  }, [caminhoes]);
  const linhas = maquina ? resumo.maquinas.filter(row => row.maquina === maquina) : resumo.maquinas;
  const indisponivel = <p className="lead">Informação indisponível sem a consulta ao Oracle.</p>;
  return <section className="entrada-cana-board" aria-label="Entrada de cana máquina com dados locais">
    <header className="entrada-cana-head"><h2>ENTRADA DE CANA MÁQUINA</h2><strong>Período {dataBr(inicio)} a {dataBr(fim)}</strong></header>
    <p className="lead">Dados locais. {situacaoTags === "consultando" ? "Consultando vínculos das tags no Oracle…" : situacaoTags === "indisponiveis" ? "Não foi possível atualizar os vínculos das tags no Oracle; são exibidos os códigos disponíveis localmente." : "Os equipamentos são identificados pela tag vigente na data do registro; tags sem vínculo permanecem sem equipamento."} Os indicadores complementares dependem do Oracle.</p>
    <CopyableKpis className="entrada-cana-kpis" title="Indicadores">
      <article><span>Ton. prevista</span><strong>—</strong></article>
      <article><span>Toneladas registradas</span><strong>{fmt(resumo.total)}</strong></article>
      <article><span>Toneladas registradas / dia</span><strong>{fmt(resumo.dias.length ? resumo.total / resumo.dias.length : null)}</strong></article>
      <article><span>Ton. máquina / dia</span><strong>—</strong></article>
      <article><span>Dias de colheita</span><strong>—</strong></article>
    </CopyableKpis>
    <div className="entrada-cana-grid">
      <CopyableVisual className="entrada-cana-panel" title="MÁQUINAS REGISTRADAS" controls={<select value={maquina} onChange={e => setMaquina(e.target.value)} aria-label="Filtrar máquina"><option value="">todos</option>{[...new Set(resumo.maquinas.map(row => row.maquina))].map(tag => <option key={tag} value={tag}>{tag}</option>)}</select>}>
        <div className="table-wrap">{linhas.length ? <table className="data indicadores-producao-table"><thead><tr><th>Tag da máquina</th><th>Equipamento</th><th>Toneladas registradas</th><th>Registros</th></tr></thead>
          <tbody>{linhas.map(row => <tr key={JSON.stringify([row.maquina, row.equipamento])}><td>{row.maquina}</td><td>{row.equipamento}</td><td>{fmt(row.peso)}</td><td>{row.registros}</td></tr>)}</tbody></table>
          : <p className="lead">Nenhum registro local encontrado neste período.</p>}</div>
      </CopyableVisual>
      <CopyableVisual className="entrada-cana-panel" title="Toneladas registradas / diária"><div className="entrada-cana-chart"><LineChart labels={resumo.dias.map(dia => dia.slice(8, 10) + "/" + dia.slice(5, 7))} series={[{label:"Toneladas",color:"#2563eb",values:resumo.dias.map(dia => resumo.porDia.get(dia) ?? 0)}]} /></div></CopyableVisual>
      <CopyableVisual className="entrada-cana-panel" title="TRATORES">{indisponivel}</CopyableVisual>
      <CopyableVisual className="entrada-cana-panel" title="Horas Produzidas Tratores">{indisponivel}</CopyableVisual>
      <CopyableVisual className="entrada-cana-panel" title="CAMINHÃO">
        {caminhoes == null ? <p className="lead">Consultando dados locais de caminhão…</p> : caminhoes === "erro" ? <p className="lead">Não foi possível consultar os dados locais de caminhão.</p> : resumoCaminhoes.itens.length ?
          <div className="table-wrap"><table className="data indicadores-producao-table"><thead><tr><th>Caminhão</th><th>Viagens registradas</th><th>Toneladas registradas</th></tr></thead><tbody>
            {resumoCaminhoes.itens.map(row => <tr key={row.caminhao}><td>{row.caminhao}</td><td>{row.viagens}</td><td>{fmt(row.peso)}</td></tr>)}</tbody></table></div>
          : <p className="lead">Nenhum registro local de caminhão no período.</p>}
      </CopyableVisual>
      <CopyableVisual className="entrada-cana-panel" title="Quantidade Viagens / Diária">
        {caminhoes == null ? <p className="lead">Consultando dados locais de caminhão…</p> : caminhoes === "erro" ? <p className="lead">Não foi possível consultar os dados locais de caminhão.</p> : <div className="entrada-cana-chart"><LineChart labels={resumo.dias.map(dia => dia.slice(8,10) + "/" + dia.slice(5,7))} series={[{label:"Viagens registradas",color:"#2563eb",values:resumo.dias.map(dia => resumoCaminhoes.porDia.get(dia) ?? 0)}]} /></div>}
        <p className="lead">Tempo médio de pátio não disponível nesta visão local.</p>
      </CopyableVisual>
    </div>
  </section>;
}
