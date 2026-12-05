import { useState } from "react";
import { api, type EntradaCanaImportType } from "../../api";
import { ColheitaFiltros, useColheitaPeriod } from "./ColheitaFiltros";
import { cell, formatOrdsDate } from "./colheita-utils";
import { useCanEditItems } from "../../lib/editAccess";

type Linha = Record<string, unknown>;
type Coluna = { chave: string; titulo: string; data?: boolean };
const colunas: Record<EntradaCanaImportType, Coluna[]> = {
  maquina: [
    {chave:"maquina",titulo:"Máquina"},{chave:"codEquipamento",titulo:"Equipamento"},{chave:"dataColheita",titulo:"Data",data:true},{chave:"fazenda",titulo:"Fazenda"},{chave:"talhao",titulo:"Talhão"},{chave:"tipoColheita",titulo:"Tipo de colheita"},{chave:"tipoCana",titulo:"Tipo de cana"},{chave:"safra",titulo:"Safra"},{chave:"peso",titulo:"Peso (t)"},{chave:"impMineral",titulo:"Impureza mineral"},
  ],
  caminhao: [
    {chave:"pesagem",titulo:"Pesagem"},{chave:"guia",titulo:"Guia"},{chave:"caminhao",titulo:"Caminhão"},{chave:"codEquipamento",titulo:"Equipamento"},{chave:"data",titulo:"Data",data:true},{chave:"fazenda",titulo:"Fazenda"},{chave:"talhao",titulo:"Talhão"},{chave:"etapa",titulo:"Etapa"},{chave:"tipoColheita",titulo:"Tipo de colheita"},{chave:"safra",titulo:"Safra"},{chave:"pesoBruto",titulo:"Peso bruto"},{chave:"pesoTara",titulo:"Tara"},{chave:"pesoLiquido",titulo:"Peso líquido"},
  ],
  tempo_patio: [
    {chave:"pesagem",titulo:"Pesagem"},{chave:"data_movimento",titulo:"Data",data:true},{chave:"fazenda",titulo:"Fazenda"},{chave:"talhao",titulo:"Talhão"},{chave:"hora_saida_campo",titulo:"Saída campo"},{chave:"hora_chegada",titulo:"Chegada"},{chave:"hora_saida",titulo:"Saída"},{chave:"tempo_percurso",titulo:"Percurso"},{chave:"tempo_patio",titulo:"Tempo pátio"},{chave:"tempo_descarga",titulo:"Descarga"},{chave:"tempo_total",titulo:"Tempo total"},{chave:"peso_ton",titulo:"Peso (t)"},
  ],
};
const titulos: Record<EntradaCanaImportType,string> = {maquina:"Entrada Cana Máquina",caminhao:"Entrada Cana Caminhão",tempo_patio:"Tempo pátio"};
const TAMANHO_PAGINA = 50;

export function ConsultaImportacoes({ tipo }: { tipo: EntradaCanaImportType }) {
  const canEdit = useCanEditItems();
  const {dataInicio,dataFim,setPeriod} = useColheitaPeriod();
  const [linhas,setLinhas] = useState<Linha[]>([]);
  const [consultado,setConsultado] = useState(false), [loading,setLoading] = useState(false), [erro,setErro] = useState(""), [busca,setBusca] = useState(""), [truncado,setTruncado] = useState(false), [pagina,setPagina] = useState(1);
  const [selecionadas,setSelecionadas] = useState<string[]>([]), [codigoEquipamento,setCodigoEquipamento] = useState(""), [salvando,setSalvando] = useState(false), [aviso,setAviso] = useState("");
  const consultar = async () => {
    if (!dataInicio || !dataFim || dataInicio > dataFim) { setErro("Informe um período válido, com início anterior ou igual ao fim."); return; }
    setLoading(true); setErro(""); setAviso(""); setSelecionadas([]); setConsultado(false); setLinhas([]); setPagina(1);
    try {
      const resultado = tipo === "maquina" ? await api.colheitaEntradaMaquina({dataInicio,dataFim}) : tipo === "caminhao" ? await api.colheitaEntradaCaminhao({dataInicio,dataFim}) : await api.colheitaTempoPatio({dataInicio,dataFim});
      setLinhas(resultado.dados.map(item => ({...item})));
      setTruncado(Boolean(resultado.resumo.truncado)); setConsultado(true);
    } catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível consultar os registros."); }
    finally { setLoading(false); }
  };
  const termo = busca.trim().toLocaleLowerCase("pt-BR");
  const filtradas = termo ? linhas.filter(row => colunas[tipo].some(col => String(row[col.chave] ?? "").toLocaleLowerCase("pt-BR").includes(termo))) : linhas;
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / TAMANHO_PAGINA));
  const paginaAtual = Math.min(pagina,totalPaginas);
  const salvarEquipamento = async () => {
    const codigo = Number(codigoEquipamento.trim());
    if (!selecionadas.length || !Number.isSafeInteger(codigo) || codigo <= 0) { setErro("Selecione as linhas e informe um código de equipamento válido."); return; }
    setSalvando(true); setErro(""); setAviso("");
    try {
      const resultado = await api.corrigirEquipamentoEntradaMaquina({ chaves: selecionadas, codEquipamento: codigo });
      setLinhas(atual => atual.map(row => selecionadas.includes(String(row.chave)) ? { ...row, codEquipamento: codigo, equipamentoManual: true } : row));
      setSelecionadas([]); setCodigoEquipamento(""); setAviso(`${resultado.atualizados} linha(s) corrigida(s). Uma nova importação manterá essas linhas.`);
    } catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível atualizar o equipamento."); }
    finally { setSalvando(false); }
  };
  return <section className="panel">
    <h3>Consultar registros — {titulos[tipo]}</h3>
    <p className="lead" style={{padding:"0 16px"}}>{tipo === "tempo_patio" ? "Consulta os registros da API padrão configurada para tempo de pátio." : "Consulta os registros armazenados localmente."} Os dados exibidos são os registros atuais, não um histórico de arquivos importados.</p>
    <ColheitaFiltros dataInicio={dataInicio} dataFim={dataFim} onChange={setPeriod} loading={loading} onConsultar={() => void consultar()} />
    {erro && <p role="alert" className="lead" style={{padding:"0 16px",color:"var(--danger)"}}>{erro}</p>}
    {aviso && <p role="status" className="lead" style={{padding:"0 16px"}}>{aviso}</p>}
    {consultado && <>
      <div className="modal-actions" style={{padding:"0 16px 12px",justifyContent:"space-between",flexWrap:"wrap",gap:8}}><label>Buscar nos resultados <input value={busca} onChange={e => {setBusca(e.target.value);setPagina(1);}} placeholder="Filtrar registros" /></label><span>{filtradas.length.toLocaleString("pt-BR")} de {linhas.length.toLocaleString("pt-BR")} registro(s)</span></div>
      {tipo === "maquina" && canEdit && <div className="modal-actions" style={{padding:"0 16px 12px",flexWrap:"wrap",gap:8}}>
        <span>{selecionadas.length} linha(s) selecionada(s)</span>
        <label>Novo código do equipamento <input value={codigoEquipamento} onChange={e => setCodigoEquipamento(e.target.value)} inputMode="numeric" placeholder="Código" /></label>
        <button type="button" className="btn primary" disabled={salvando || loading || !selecionadas.length} onClick={() => void salvarEquipamento()}>{salvando ? "Salvando…" : "Atualizar selecionadas"}</button>
      </div>}
      {truncado && <p className="lead" style={{padding:"0 16px"}}>A consulta atingiu o limite de registros. Reduza o período para consultar os demais.</p>}
      {filtradas.length ? <><div className="table-wrap"><table className="data"><thead><tr>{tipo === "maquina" && canEdit && <th>Selecionar</th>}{colunas[tipo].map(col => <th key={col.chave}>{col.titulo}</th>)}</tr></thead><tbody>{filtradas.slice((paginaAtual-1)*TAMANHO_PAGINA,paginaAtual*TAMANHO_PAGINA).map((row,index) => <tr key={String(row.chave ?? (paginaAtual-1)*TAMANHO_PAGINA+index)}>{tipo === "maquina" && canEdit && <td><input type="checkbox" aria-label={`Selecionar linha ${String(row.maquina ?? "")} ${String(row.dataColheita ?? "")}`} checked={selecionadas.includes(String(row.chave))} onChange={e => setSelecionadas(atual => e.target.checked ? [...atual, String(row.chave)] : atual.filter(chave => chave !== row.chave))} /></td>}{colunas[tipo].map(col => <td key={col.chave}>{col.data ? formatOrdsDate(row[col.chave] == null ? null : String(row[col.chave])) : cell(row[col.chave])}{col.chave === "codEquipamento" && row.equipamentoManual ? " (manual)" : ""}</td>)}</tr>)}</tbody></table></div><div className="modal-actions" style={{padding:"12px 16px",gap:10}}><button type="button" className="btn" disabled={paginaAtual<=1} onClick={() => setPagina(paginaAtual-1)}>Anterior</button><span>Página {paginaAtual} de {totalPaginas}</span><button type="button" className="btn" disabled={paginaAtual>=totalPaginas} onClick={() => setPagina(paginaAtual+1)}>Próxima</button></div></> : <p className="lead" style={{padding:"0 16px"}}>Nenhum registro encontrado para a consulta.</p>}
    </>}
  </section>;
}
