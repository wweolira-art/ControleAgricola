from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.lib.utils import ImageReader
from xml.sax.saxutils import escape

root=Path(__file__).resolve().parents[1]
out=root/'output/pdf/custos-pitomba-talhao-12-detalhado.pdf'
out.parent.mkdir(parents=True,exist_ok=True)
navy='#123552'; ink='#19364B'; muted='#536A78'; green='#167758'; pale='#EDF4F6'
C=colors.HexColor
styles=getSampleStyleSheet()
styles.add(ParagraphStyle('BodyRpt',fontName='Helvetica',fontSize=10,leading=15,textColor=C(muted),spaceAfter=8))
styles.add(ParagraphStyle('HeadingRpt',fontName='Helvetica-Bold',fontSize=15,leading=19,textColor=C(navy),spaceBefore=10,spaceAfter=8))
styles.add(ParagraphStyle('CellRpt',fontName='Helvetica',fontSize=9,leading=12,textColor=C(ink)))
styles.add(ParagraphStyle('RightRpt',fontName='Helvetica-Bold',fontSize=9,leading=12,textColor=C(ink),alignment=TA_RIGHT))
styles.add(ParagraphStyle('GroupRpt',fontName='Helvetica-Bold',fontSize=10,leading=13,textColor=C(navy)))
styles.add(ParagraphStyle('GroupRight',fontName='Helvetica-Bold',fontSize=10,leading=13,textColor=C(navy),alignment=TA_RIGHT))
def P(s,style='BodyRpt'): return Paragraph(escape(str(s)),styles[style])
def money(v): return 'R$ '+f'{v:,.2f}'.replace(',','X').replace('.',',').replace('X','.')
def heading(s): return P(s,'HeadingRpt')
def table(items,group=False):
    data=[[P(a,'GroupRpt' if group else 'CellRpt'),P(money(b),'GroupRight' if group else 'RightRpt')] for a,b in items]
    t=Table(data,colWidths=[385,140],hAlign='LEFT')
    rules=[('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),8),('RIGHTPADDING',(0,0),(-1,-1),8),('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4)]
    if group: rules.append(('BACKGROUND',(0,0),(-1,-1),C(pale)))
    else:
        for n in range(0,len(data),2): rules.append(('BACKGROUND',(0,n),(-1,n),C('#F4F7F8')))
    t.setStyle(TableStyle(rules)); return t
def page(c,doc):
    w,h=A4
    c.setFillColor(C(navy));c.rect(0,h-82,w,82,fill=1,stroke=0)
    c.setFillColor(colors.white);c.roundRect(32,h-70,49,58,6,fill=1,stroke=0)
    c.drawImage(ImageReader(str(root/'PlanejamentoAgricola/public/elejota-agro-logo.png')),37,h-65,39,48,mask='auto',preserveAspectRatio=True,anchor='c')
    c.setFont('Helvetica-Bold',17);c.setFillColor(colors.white);c.drawString(94,h-34,'Relatório de custos agrícolas')
    c.setFont('Helvetica',10);c.drawString(94,h-52,'Pitomba 40800  |  Talhão 12  |  Safra 25/26')
    c.setStrokeColor(C('#D6E1E6'));c.line(34,34,w-34,34)
    c.setFillColor(C(muted));c.setFont('Helvetica',8);c.drawString(34,20,'Controle Agrícola  •  Consulta Oracle')
    c.drawRightString(w-34,20,f'Página {doc.page}')

groups=[
('13 · Aplicação de herbicida pré - TCS',5429.472405695159,[(24341,'Boral Full',1961.2950359891609),(14165,'Alion',1845.2358997059982),(2787,'Metribuzin / Cookie',1578.84),(15612,'Nufuron / Zartan / Derrete / Milha',44.10147)]),
('53 · Adubação - TCS',4998.70,[(26606,'Adubo 15-07-24',4268.25),(12736,'Adubo 16-16-16',730.45)]),
('54 · Aplicação de calcário - TCS',791.264999565,[(17367,'Calcário puro',791.264999565)]),
('56 · Pós-geral',728.73005322837,[(15414,'Picloram / Browser',468),(1751,'Atrazina / Siptran / Facero SC / Gesaprim 500 - 20L',195.48),(10913,'Mesotriona',59.54845349277),(23864,'Bio Oil',5.7)]),
('61 · Aplicação de inseticida aérea - TCS',955.9537749230657,[(14109,'Altacor',955.9537749230657)]),
('97 · Carregamento de cana inteira - moagem',46.44,[(4239,'Arreio / Fluroxipir P Nortox',39.84),(1751,'Atrazina / Siptran / Facero SC / Gesaprim 500 - 20L',6.60)]),
('195 · Aplicação de corretivo - gesso',880.4999779875,[(22347,'Gesso agrícola mineral natural refinado a granel',880.4999779875)]),
('196 · 2ª adubação em cana soca - TCS',18780.30,[(26606,'Adubo 15-07-24',18780.30)]),
('218 · Tratamento de soqueira - TCS',912.2504331120597,[(4450,'Potamol ML1410',593.7),(22386,'Bio Green 2,5 kg',120.63177883904),(23289,'Tec Finish 2,5 kg',98.96),(23305,'Tec White 2,5 kg',98.96)]),
('357 · Segunda aplicação aérea - adubo foliar',2715.3122857208596,[(1179,'Priori Xtra',808.5346099264915),(4453,'MS Cana',643.4952760482787),(4450,'Potamol ML1410',504.9458529655267),(4451,'Kymon Plus',258.16),(4452,'N-32',238.95776415992475),(25672,'MN 25 RR',150.16512547166883),(6659,'MS Boro',111.05172754025529)]),
('384 · Pré-maturação aérea - TCS',1742.5505613652012,[(8846,'Peso Mais',1543.226352505584),(4451,'Kymon Plus',199.32)]),
('500 · Liberação de cotésia - TCS',612,[(9576,'Cotésia (copo com 1.500)',612)]),
('699 · Adubação com boro - TCS',429.0535376717861,[(25104,'MIB Produbor 10% K Gran',429.0535376717861)])]
# Os valores apresentados por produto seguem os apontamentos, com arredondamento em centavos.
story=[]
story += [heading('Resumo executivo'),P('Período de 01/09/2025 a 31/08/2026. Valores em reais.')]
story += [table([('Total estimado revisado',61252.29)],True),Spacer(1,12)]
story += [table([('Insumos',39022.53),('Mão de obra direta',3050.68),('Serviços de terceiros',13547.40),('Mecanização rateada revisada',2660.63),('Oficina',303.67),('Transporte',108.13),('Outros serviços operacionais',2.49),('Administrativo e apoio',1017.57),('Arrendamento estimado',1539.19)])]
story += [Spacer(1,16),heading('Critérios e ressalvas'),P('Os insumos usam quantidade apontada multiplicada pelo custo unitário da requisição. A mão de obra e os serviços são valores dos registros diretos consultados.'),P('A mecanização foi recalculada pelo histórico do objeto de custo vigente na data do apontamento, com distribuição mensal por horas. Foram encontrados 30 h de máquinas vinculadas ao talhão.'),P('Os demais indiretos foram estimados a partir da matriz de rateio do sistema, distribuída ao talhão pela área apontada no mês e objeto de custo. A atribuição e possíveis sobreposições ainda exigem conciliação contábil.'),P('Não foi confirmado contrato vigente de parceria para Pitomba 40800 no período. O arrendamento é uma estimativa de rateio. Pitomba 70800 corresponde a outro cadastro e foi excluída.')]
for title, subset in [('Insumos por atividade · 1 de 2',groups[:7]),('Insumos por atividade · 2 de 2',groups[7:])]:
    story += [PageBreak(),heading(title),P('Produtos identificados pelo código e pela atividade do apontamento.')]
    for name,total,products in subset:
        story += [table([(name,total)],True),table([(f'{code}  ·  {desc}',val) for code,desc,val in products]),Spacer(1,7)]
    if title.endswith('2 de 2'):
        story += [P('Total dos insumos: R$ 39.022,53.'),P('O carregamento de cana inteira contém herbicidas no apontamento. Convém verificar a vinculação na origem.')]
story += [PageBreak(),heading('Demais custos · detalhamento'),heading('Serviços de terceiros · R$ 13.547,40'),table([
 ('329 · Corte de cana-semente - terceiro',6401.93),('166 · Transporte de pessoal - corte de semente',3389.47),('327 · Replanta de cana - terceiro - tratos de cana soca',2971.20),('320 · Apoio à replanta - carregamento de semente',784.80)]),
 heading('Mão de obra direta · R$ 3.050,68'),table([('122 · Serviço Apoio Adm-C.Rec-Fertirrigação',1996.48),('114 · Tratores de Pneus Leves',722.64),('51 · Aplicação de herbicida - TC.Soca',221.04),('134 · Adm - Controle de Pragas e Doenças',110.52)]),
 heading('Mecanização rateada revisada · R$ 2.660,63'),table([('Combustíveis e lubrificantes',1090.9375101074347),('Funcionários',981.4394634065782),('Manutenção',512.5363799226042),('Serviços de terceiros',41.54964823716876),('Seguros',20.756698040108372),('Comunicação e informação',9.391151832460732),('Materiais e consumo',4.020052356020942)]),
 heading('Indiretos estimados'),P('O arrendamento corresponde ao empenho 170, Arrendamentos Agrícolas, objeto 138, Parceria Agrícola Cana. O administrativo inclui salários, serviços avulsos, tributos, honorários e software. A oficina e o transporte incluem despesas operacionais rateadas.'),P('Os valores foram arredondados para centavos na apresentação.')]
story += [PageBreak(),heading('Custos indiretos · composição selecionada'),P('As parcelas abaixo são exemplos dos lançamentos que compõem os grupos indiretos já apresentados no resumo. Não devem ser somadas novamente.'),
 table([('Arrendamentos agrícolas · objeto 138',1539.1921395076417)],True),
 Spacer(1,12),heading('Lançamentos selecionados do administrativo e apoio'),
 table([('Ordenados e salários · administração agrícola',215.91613164176388),('Serviços avulsos indedutíveis',70.67087272475489),('ICMS',59.08116083332453),('Honorários advocatícios',50.49365298057165),('Aluguéis de software',47.99259334955675),('Provisão de férias',37.645950697535575),('Consultoria agrícola',25.98023269273785)]),
 Spacer(1,14),P('O total de administrativo e apoio no resumo é R$ 1.017,57. Os exemplos acima representam parte desse valor. Oficina, transporte e outros serviços operacionais somam R$ 414,29 estimados.'),P('Os valores foram atribuídos ao talhão proporcionalmente à área apontada por mês e objeto de custo. A confirmação de um contrato de arrendamento vigente para a fazenda 40800 permanece pendente.')]
doc=SimpleDocTemplate(str(out),pagesize=A4,leftMargin=35,rightMargin=35,topMargin=96,bottomMargin=46)
doc.build(story,onFirstPage=page,onLaterPages=page)
print(out)
