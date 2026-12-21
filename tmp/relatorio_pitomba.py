from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.lib.enums import TA_LEFT

root = Path(__file__).resolve().parents[1]
out = root / 'output' / 'pdf'
out.mkdir(parents=True, exist_ok=True)
pdf = out / 'custos-pitomba-talhao-12.pdf'
c = canvas.Canvas(str(pdf), pagesize=A4)
c.setTitle('Custos diretos e indiretos | Pitomba - Talhão 12')
W,H=A4
navy='#123552'; ink='#18334A'; muted='#526575'; teal='#167758'; pale='#EDF4F6'; border='#D6E1E6'
def col(s): return colors.HexColor(s)
def box(x,y,w,h,fill,stroke=None,r=0):
    c.setFillColor(col(fill))
    if stroke: c.setStrokeColor(col(stroke))
    c.roundRect(x,y,w,h,r,fill=1,stroke=int(bool(stroke))) if r else c.rect(x,y,w,h,fill=1,stroke=int(bool(stroke)))
def txt(x,y,s,size=10,color=ink,font='Helvetica'):
    c.setFillColor(col(color)); c.setFont(font,size); c.drawString(x,y,s)
def right(x,y,s,size=10,color=ink,font='Helvetica'):
    c.setFillColor(col(color)); c.setFont(font,size); c.drawRightString(x,y,s)
def para(s,x,top,w,size=10):
    style=ParagraphStyle('p',fontName='Helvetica',fontSize=size,leading=size*1.42,textColor=col(muted))
    p=Paragraph(s,style); _,h=p.wrap(w,700); p.drawOn(c,x,top-h); return top-h
def header(page,subtitle):
    box(0,H-112,W,112,navy)
    box(30,H-92,67,72,'#FFFFFF',r=8)
    c.drawImage(ImageReader(str(root/'PlanejamentoAgricola/public/elejota-agro-logo.png')),36,H-87,55,61,mask='auto',preserveAspectRatio=True,anchor='c')
    txt(112,H-40,'Relatório de custos agrícolas',19,'#FFFFFF','Helvetica-Bold')
    txt(112,H-60,subtitle,11,'#DCE9F0')
    txt(112,H-79,'Pitomba 40800  |  Talhão 12',10,'#DCE9F0')
    c.setStrokeColor(col(border)); c.line(32,35,W-32,35)
    txt(32,21,'Controle Agrícola  •  Consulta Oracle',8,muted)
    right(W-32,21,f'{page} / 2',8,muted)
def section(y,title):
    txt(34,y,title,13,navy,'Helvetica-Bold'); return y-14
def rows(y,items):
    for i,(label,val) in enumerate(items):
        if i%2==0: box(34,y-8,W-68,26,pale,r=3)
        txt(43,y,label,10); right(W-43,y,val,10,ink,'Helvetica-Bold')
        y-=27
    return y
def end(): c.showPage()
header(1,'Resumo • 01/09/2025 a 31/08/2026')
box(34,H-190,W-68,61,'#E5F3EC',r=9)
txt(47,H-151,'TOTAL ESTIMADO',9,teal,'Helvetica-Bold')
txt(47,H-177,'R$ 60.995,80',21,navy,'Helvetica-Bold')
y=section(H-220,'Custos diretos identificados')
y=rows(y-12,[('Insumos','R$ 39.022,53'),('Mão de obra direta','R$ 3.050,68'),('Serviços de terceiros','R$ 13.547,40')])
y=section(y-17,'Mecanização rateada')
y=rows(y-12,[('Equipamentos e despesas de mecanização','R$ 2.404,14')])
y=section(y-17,'Custos indiretos estimados')
y=rows(y-12,[('Oficina','R$ 303,67'),('Transporte','R$ 108,13'),('Outros serviços operacionais','R$ 2,49'),('Administrativo e apoio','R$ 1.017,57'),('Arrendamento','R$ 1.539,19')])
para('Valores indiretos estimados por proporção da área apontada no mês e objeto de custo. O total requer conciliação contábil para confirmar a atribuição e eliminar possíveis sobreposições.',34,y-9,W-68,9)
end()
header(2,'Detalhamento e critérios de cálculo')
y=section(H-146,'Composição da mecanização')
y=rows(y-12,[('Combustíveis e lubrificantes','R$ 1.107,99'),('Manutenção','R$ 570,37'),('Funcionários da mecanização','R$ 655,89'),('Serviços de terceiros','R$ 36,71'),('Seguros','R$ 18,02'),('Comunicação','R$ 10,61'),('Materiais e consumo','R$ 4,54')])
y=section(y-18,'Origem e critérios')
y=para('Insumos foram consultados nos apontamentos agrícolas e itens de requisição. Mão de obra veio dos apontamentos de RH e serviços de terceiros dos itens de contratos variáveis.',34,y-3,W-68)
y=para('A mecanização foi distribuída por horas trabalhadas, mês e objeto de custo. Os demais indiretos partiram da matriz de rateio do sistema e foram estimados para o talhão pela área apontada no mesmo mês e objeto.',34,y-10,W-68)
y=section(y-26,'Arrendamento e contratos')
y=para('Para Pitomba 40800, os contratos de parceria 60 e 50 encontrados encerram-se em 30/06/2022 e 20/09/2022, respectivamente. Não foi confirmado contrato vigente no período analisado para essa fazenda. O valor de R$ 1.539,19 é uma estimativa contábil rateada.',34,y-3,W-68)
y=para('Pitomba 70800 é outro cadastro e não compõe os valores deste relatório. O contrato 61 dessa fazenda não foi atribuído à Pitomba 40800.',34,y-10,W-68)
para('Os valores foram arredondados para centavos na apresentação. A soma pode apresentar diferença de centavos em relação ao cálculo com precisão integral.',34,y-12,W-68,9)
end()
c.save()
print(pdf)
