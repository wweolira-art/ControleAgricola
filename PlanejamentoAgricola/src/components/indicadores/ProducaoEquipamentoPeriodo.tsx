import { ConsultaButton } from "../ConsultaButton";
import { Fragment, useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { calcularProducaoEquipamento, periodosProducaoEquipamento, type ProducaoEquipamentoDia } from "../../lib/producao-equipamento-periodo";
import { baixarImagemProducaoPeriodo } from "../../lib/producao-periodo-imagem";

function hojeFortaleza() {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const parte = (tipo: string) => partes.find((item) => item.type === tipo)?.value ?? "";
  return `${parte("year")}-${parte("month")}-${parte("day")}`;
}
const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const formatar = (value: number) => value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nomes = { colhedora: "Colhedoras", trator: "Tratores", caminhao: "Caminhões" } as const;

export function ProducaoEquipamentoPeriodo() {
  const [referencia, setReferencia] = useState(hojeFortaleza);
  const [registros, setRegistros] = useState<ProducaoEquipamentoDia[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");
  const [carregado, setCarregado] = useState(false);
  const [truncado, setTruncado] = useState(false);
  const [gerandoImagem, setGerandoImagem] = useState(false);
  const [erroImagem, setErroImagem] = useState("");
  const consultar = useCallback(async () => {
    const hoje = hojeFortaleza(), periodo = periodosProducaoEquipamento(hoje);
    setLoading(true); setErro(""); setCarregado(false);
    try {
      const data = await api.indicadoresColheitaProducao({ dataInicio: periodo.consultaInicio, dataFim: hoje, refDate: hoje, modo: "entrada" });
      if (!data.producaoDiariaPorCategoria) throw new Error("A API ainda não disponibiliza a produção por equipamento. Atualize o servidor e tente novamente.");
      setRegistros(data.producaoDiariaPorCategoria); setReferencia(hoje); setTruncado(Boolean(data.resumo.truncadoEntrada)); setCarregado(true);
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void consultar(); }, [consultar]);
  const periodo = periodosProducaoEquipamento(referencia);
  const rows = calcularProducaoEquipamento(registros, referencia);
  const gerarImagem = async () => {
    setGerandoImagem(true); setErroImagem("");
    try { await baixarImagemProducaoPeriodo(rows, referencia, truncado); }
    catch (e) { setErroImagem(e instanceof Error ? e.message : "Não foi possível gerar a imagem."); }
    finally { setGerandoImagem(false); }
  };
  return <section className="panel producao-periodo-visual">
    <h3>Produção por equipamento <span className="panel-h3-actions"><ConsultaButton type="button" className="btn no-print" loading={loading} onClick={() => void consultar()}>{loading ? "Consultando…" : "Atualizar"}</ConsultaButton>{" "}
      <button type="button" className="btn copy-visual-btn no-print" disabled={!carregado || !rows.length || gerandoImagem} onClick={() => void gerarImagem()} title="Baixar imagem completa com logotipo" aria-label="Baixar imagem completa com logotipo"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.6"/><path d="M11 5V3.4A1.4 1.4 0 0 0 9.6 2H3.4A1.4 1.4 0 0 0 2 3.4v6.2A1.4 1.4 0 0 0 3.4 11H5" fill="none" stroke="currentColor" strokeWidth="1.6"/></svg></button></span></h3>
    <p className="lead">Produção em toneladas. Dia: {dataBr(periodo.ontem)}; semana: {dataBr(periodo.semanaInicio)} a {dataBr(periodo.hoje)}; mês: {dataBr(periodo.mesInicio)} a {dataBr(periodo.hoje)}; safra: {dataBr(periodo.safraInicio)} a {dataBr(periodo.hoje)}.</p>
    <p className="lead">Os valores são apresentados por categoria, pois a mesma cana pode aparecer em colhedoras, tratores e caminhões.</p>
    {erro ? <p className="lead" role="alert" style={{ color: "var(--danger)" }}>{erro}</p> : null}
    {erroImagem ? <p className="lead" role="alert">{erroImagem}</p> : null}
    {truncado && carregado ? <p className="lead" role="alert">A consulta retornou dados parciais; os valores podem estar incompletos.</p> : null}
    {loading ? <p className="lead">Consultando a produção da safra…</p> : carregado && !rows.length ? <p className="lead">Nenhuma produção encontrada para os equipamentos no período.</p> : null}
    {carregado && rows.length ? <div className="table-wrap"><table className="data">
      <thead><tr><th>Equipamento</th><th className="num">Dia — ontem</th><th className="num">Semana</th><th className="num">Mês</th><th className="num">Acumulado — safra</th></tr></thead>
      <tbody>{(["colhedora", "trator", "caminhao"] as const).map((categoria) => {
        const grupo = rows.filter((row) => row.categoria === categoria);
        if (!grupo.length) return null;
        return <Fragment key={categoria}><tr className="resumo-transporte-total"><td colSpan={5}><strong>{nomes[categoria]}</strong></td></tr>{grupo.map((row) => <tr key={`${categoria}-${row.codEquipamento}`}><td>{row.equipamento}</td><td className="num">{formatar(row.dia)}</td><td className="num">{formatar(row.semana)}</td><td className="num">{formatar(row.mes)}</td><td className="num">{formatar(row.acumulado)}</td></tr>)}</Fragment>;
      })}</tbody>
    </table></div> : null}
  </section>;
}
