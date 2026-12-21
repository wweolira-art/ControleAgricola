import { useMemo } from "react";
import type { ColheitaMaquinaRow } from "../../api";

export function EntradaCanaLocal({ rows, inicio, fim }: { rows: ColheitaMaquinaRow[]; inicio: string; fim: string }) {
  const resumo = useMemo(() => {
    const maquinas = new Map<string, { maquina: string; equipamento: string; registros: number; peso: number }>();
    let total = 0;
    for (const row of rows) {
      const maquina = String(row.maquina ?? "Não informada");
      const equipamento = row.codEquipamento == null ? "—" : String(row.codEquipamento);
      const chave = JSON.stringify([maquina, equipamento]);
      const grupo = maquinas.get(chave) ?? { maquina, equipamento, registros: 0, peso: 0 };
      grupo.registros++;
      grupo.peso += row.peso ?? 0;
      total += row.peso ?? 0;
      maquinas.set(chave, grupo);
    }
    return { total, maquinas: [...maquinas.values()].sort((a, b) => a.maquina.localeCompare(b.maquina, "pt-BR", { numeric: true })) };
  }, [rows]);
  const numero = (valor: number) => valor.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return <section className="panel" aria-label="Entradas de cana locais">
    <h3>Entradas de cana armazenadas localmente</h3>
    <p className="lead">Período: {inicio.split("-").reverse().join("/")} a {fim.split("-").reverse().join("/")}. Os totais incluem todas as máquinas registradas, sem classificação por tipo de equipamento.</p>
    <div className="kpis"><div className="kpi"><span>Registros</span><strong>{numero(rows.length)}</strong></div>
      <div className="kpi"><span>Peso total registrado (t)</span><strong>{numero(resumo.total)}</strong></div></div>
    {resumo.maquinas.length ? <div className="table-wrap"><table className="data"><thead><tr><th>Máquina</th><th>Cód. equipamento local</th><th>Registros</th><th>Peso (t)</th></tr></thead>
      <tbody>{resumo.maquinas.map(row => <tr key={JSON.stringify([row.maquina, row.equipamento])}><td>{row.maquina}</td><td>{row.equipamento}</td><td>{numero(row.registros)}</td><td>{numero(row.peso)}</td></tr>)}</tbody></table></div>
      : <p className="lead">Nenhum registro local encontrado neste período.</p>}
  </section>;
}
