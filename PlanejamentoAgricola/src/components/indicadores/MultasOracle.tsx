import { useEffect, useState } from "react";
import { multasApi, type MultaOracle } from "../../api";

const moeda = (n: number | null) => n == null ? "—" : n.toLocaleString("pt-BR", {style:"currency",currency:"BRL"});
const data = (s: string | null) => s ? s.split("-").reverse().join("/") : "—";
export function MultasOracle({ equipamento, selecionada, onSelecionar }: { equipamento: string; selecionada: string; onSelecionar?: (multa: MultaOracle | null) => void }) {
  const [itens, setItens] = useState<MultaOracle[]>([]);
  const [situacao, setSituacao] = useState("Digite o código numérico do equipamento para consultar o Oracle.");
  useEffect(() => {
    let ativo = true;
    setItens([]);
    const codigo = equipamento.trim();
    if (!/^\d{1,12}$/.test(codigo)) { setSituacao("Digite o código numérico do equipamento para consultar o Oracle."); return () => {ativo = false;}; }
    setSituacao("Consultando multas no Oracle…");
    const timer = window.setTimeout(() => { void multasApi.oracle(codigo).then(rows => {if (ativo) {setItens(rows);setSituacao(rows.length ? "Selecione a multa correspondente para vinculá-la ao lançamento." : "Nenhuma multa encontrada no Oracle para este equipamento.");}}).catch(e => {if (ativo) setSituacao(e instanceof Error ? e.message : "Não foi possível consultar o Oracle.");}); }, 500);
    return () => {ativo = false; window.clearTimeout(timer);};
  }, [equipamento]);
  const exibidos = onSelecionar ? itens : itens.filter(item => `D:${item.ID_DEBITO}` === selecionada);
  return <section className="multas-oracle"><h3>Multas do equipamento no Oracle</h3><p role="status">{situacao}</p>{selecionada && <p>Débito vinculado: <strong>{selecionada.startsWith("D:") ? selecionada.slice(2) : selecionada}</strong> {onSelecionar && <button className="btn btn-small" type="button" onClick={() => onSelecionar(null)}>Remover vínculo</button>}</p>}{!onSelecionar && itens.length > 0 && !exibidos.length && <p>O débito vinculado não foi encontrado neste equipamento.</p>}{exibidos.length > 0 && <div className="multas-tabela"><table><thead><tr><th>ID do débito</th><th>Data lançamento</th><th>Vencimento</th><th>Valor</th><th>Parcela</th><th>Fornecedor</th><th>Situação</th><th>Documento</th><th>Integração</th>{onSelecionar && <th>Vínculo</th>}</tr></thead><tbody>{exibidos.map(m => <tr key={m.ID_DEBITO}><td>{m.ID_DEBITO}</td><td>{data(m.DATA_LANCAMENTO)}</td><td>{data(m.VENCIMENTO)}</td><td>{moeda(m.VALOR)}</td><td>{m.PARCELA ?? "—"}</td><td>{m.COD_FORNECEDOR ?? "—"}</td><td>{m.SITUACAO === "G" ? "Gerado" : m.SITUACAO || "—"}</td><td>{m.DOCUMENTO ?? "—"}</td><td>{m.NUMERO_INTEGRACAO ?? "—"}</td>{onSelecionar && <td><button type="button" className="btn btn-small" onClick={() => onSelecionar(m)}>{`D:${m.ID_DEBITO}` === selecionada ? "Reaplicar dados" : "Vincular"}</button></td>}</tr>)}</tbody></table></div>}<small>Ao vincular, o valor e o vencimento disponíveis no Oracle preenchem o lançamento. A situação “Gerado” não confirma pagamento e não altera o status local.</small></section>;
}
