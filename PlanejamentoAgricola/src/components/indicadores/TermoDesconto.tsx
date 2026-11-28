import { useRef, useState } from "react";
import type { FuncionarioMulta, Multa } from "../../api";

const dataBR = (data: string | undefined) => data ? data.split("-").reverse().join("/") : "________________";
const dinheiro = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function imagemComoDataUrl(url: string) {
  try {
    const resposta = await fetch(url);
    if (!resposta.ok) return null;
    const blob = await resposta.blob();
    return await new Promise<string | null>((resolve) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(typeof leitor.result === "string" ? leitor.result : null);
      leitor.onerror = () => resolve(null);
      leitor.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function TermoDesconto({ multas, funcionarios, multaInicialId }: { multas: Multa[]; funcionarios: FuncionarioMulta[]; multaInicialId?: number }) {
  const multa = multas.find(item => item.id === multaInicialId);
  const funcionario = multa?.matricula ? funcionarios.find(item => item.matricula === multa.matricula) : undefined;
  const [erro, setErro] = useState("");
  const preview = useRef<HTMLDivElement>(null);
  const imprimir = async () => {
    const janela = window.open("", "_blank");
    if (!janela || !preview.current) { setErro("Permita a abertura de janelas para imprimir o termo."); return; }
    setErro("");
    const logo = preview.current.querySelector("img");
    if (logo && !logo.complete) {
      await new Promise<void>((resolve) => {
        logo.addEventListener("load", () => resolve(), { once: true });
        logo.addEventListener("error", () => resolve(), { once: true });
      });
    }
    janela.document.title = "Autorização de desconto em folha";
    const estilo = janela.document.createElement("style");
    estilo.textContent = "@page{size:A4;margin:22mm}body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.65;color:#000}h2{text-align:center;font-size:14pt;margin:0 0 32px}.multas-termo-brand{display:flex;align-items:center;gap:12px;margin-bottom:16px;color:#0c2a4d}.multas-termo-brand img{width:96px;height:auto}.multas-termo-brand div{display:grid;gap:2px}.multas-termo-brand strong{font-size:12pt;letter-spacing:.08em}.multas-termo-brand span{font-size:8pt;letter-spacing:.08em}p{margin:0 0 16px}.termo-local{text-align:center;margin-top:35px}.termo-assinatura{text-align:center;margin-top:65px;break-inside:avoid}";
    janela.document.head.appendChild(estilo);
    const copia = preview.current.cloneNode(true) as HTMLElement;
    janela.document.body.appendChild(copia);
    const logoImpresso = copia.querySelector("img");
    if (logoImpresso) {
      const logoDataUrl = await imagemComoDataUrl("/elejota-agro-logo.png");
      if (logoDataUrl) logoImpresso.src = logoDataUrl;
    }
    if (logoImpresso && !logoImpresso.complete) {
      await new Promise<void>((resolve) => {
        logoImpresso.addEventListener("load", () => resolve(), { once: true });
        logoImpresso.addEventListener("error", () => resolve(), { once: true });
      });
    }
    janela.focus(); janela.print();
  };
  return <section className="multas-termo-preview">
    <h2>Prévia do termo</h2>
    <p>Os dados não informados no cadastro ou no lançamento ficam em branco para preenchimento.</p>
    {erro && <p role="alert" className="multas-alerta">{erro}</p>}
    <button type="button" className="btn primary" onClick={imprimir}>Imprimir / salvar em PDF</button>
    <div ref={preview} className="multas-termo-documento">
      <div className="multas-termo-brand"><img src="/elejota-agro-logo.png" alt="Elejota Agro" /><div><strong>ELEJOTA AGRO</strong><span>GRUPO LUIZ JATOBÁ</span></div></div>
      <h2>AUTORIZAÇÃO DE DESCONTO EM FOLHA DE PAGAMENTO</h2>
      <p>Eu, {multa?.motorista || "________________"}, portador(a) do CPF nº {funcionario?.cpf || "________________"}, matrícula {multa?.matricula || "________________"}, funcionário(a) da empresa {funcionario?.empresa || "________________"}, no cargo de {funcionario?.cargo || "________________"}, autorizo o desconto em folha de pagamento referente à multa de trânsito abaixo:</p>
      <p>Número da multa: ________________</p>
      <p>Infração: {multa?.infracao || "________________"}</p>
      <p>Data da infração: {dataBR(multa?.data)}</p>
      <p>Equipamento: {multa?.veiculo || "________________"}</p>
      <p>Placa do veículo: ________________</p>
      <p>Valor da multa: {multa ? dinheiro(multa.valor) : "________________"}</p>
      <p>Quantidade de parcelas: ________________</p>
      <p>Valor de cada parcela: ________________</p>
      <p>Declaro estar ciente da infração e do respectivo desconto.</p>
      <p className="termo-local">________________, ____ / ____ / ________</p>
      <p className="termo-assinatura">________________________________________<br />Assinatura do(a) funcionário(a)</p>
    </div>
  </section>;
}
