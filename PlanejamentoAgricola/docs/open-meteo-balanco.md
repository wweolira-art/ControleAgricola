# Open-Meteo no balanço hídrico

## Origem e localização

O servidor lê `public/data/Fazendas.json` ou o caminho configurado em
`FAZENDAS_GEOJSON_PATH`. Relaciona `Cod_fazend` ao código da fazenda e utiliza
a média dos vértices do primeiro anel do primeiro polígono como ponto representativo.
Talhões da mesma fazenda compartilham a estimativa meteorológica. O ponto pode
não representar toda a extensão de uma fazenda. Confira a geometria cadastrada.

## Consultas

* [Documentação Open-Meteo](https://open-meteo.com/en/docs)
* [Histórico](https://open-meteo.com/en/docs/historical-weather-api) em
  `archive-api.open-meteo.com/v1/archive`
* [Previsão](https://open-meteo.com/en/docs) em `api.open-meteo.com/v1/forecast`

São solicitadas as séries diárias `et0_fao_evapotranspiration` e
`precipitation_sum` com `timezone=America/Maceio`. As unidades retornadas
devem ser mm. ETo representa evapotranspiração de referência diária calculada
pelo modelo meteorológico. O histórico representa estimativas de reanálise.
Previsões abrangem hoje e até 15 dias seguintes e podem mudar.

## Armazenamento e falhas

A tabela SQLite `biometria_meteo` guarda fazenda, latitude, longitude, dia,
fonte, horário UTC da consulta, ETo e chuva. A chave primária combina fazenda,
coordenadas, dia e fonte. O histórico completo é reutilizado e previsões são
atualizadas após seis horas. Dados ausentes ficam nulos e novas consultas
podem recuperá-los. Erros HTTP, incluindo 429, e tempo limite de 25 segundos
geram aviso. Dados em cache permanecem disponíveis. Consulte as condições
de uso da Open-Meteo para implantação comercial.

## Cálculo

O balanço usa a chuva do Oracle quando disponível para o dia e a fazenda.
Open-Meteo fornece chuva de complemento. ETo diária é agregada por fazenda
e mês. A ETc corresponde à ETo multiplicada pelo Kc configurado para a fase
do mês. O saldo é chuva + irrigação − ETc. Ausências impedem o saldo do mês.
Os coeficientes e fases são configurados no painel e salvos no navegador
para a seleção de talhões e safra. O saldo é simplificado e não considera
armazenamento de água no solo.

## Prova de conceito

Em 19/12/2026, fazenda 40200, coordenadas -9,800138 e -36,130506.
Consulta real ao histórico para 01 a 05/09/2025.

| Dia | ETo (mm) | Chuva (mm) |
| --- | ---: | ---: |
| 01/09 | 3,40 | 3,70 |
| 02/09 | 3,58 | 2,50 |
| 03/09 | 4,33 | 1,50 |
| 04/09 | 3,09 | 7,60 |
| 05/09 | 2,23 | 9,60 |

O retorno confirmou `daily_units` em mm e fuso America/Maceio.
O servidor recuperou os mesmos valores e gravou as cinco linhas no SQLite.

## Verificação do cálculo

Fazenda 41700, talhão 35, 13/09/2026. A consulta real retornou ETo de 5,54 mm
e chuva de 0 mm. O Oracle forneceu lâmina de 28,4495 mm. Para demonstrar o
cálculo foi usado Kc de 0,70 como parâmetro de teste, sem gravá-lo como
coeficiente agronômico de produção. ETc = 3,878 mm e saldo = 24,5715 mm.

Os testes automatizados do balanço verificam fases, ausência de dados e sinais
do saldo. Execute `node --import tsx --test server/indicadores/balanco-hidrico.test.ts`
na pasta PlanejamentoAgricola.

Também foi consultada a previsão para a fazenda 40200 em 19/12/2026.
O retorno foi ETo 5,39 mm e precipitação 5,00 mm. Duas consultas seguidas ao
histórico retornaram o mesmo horário de armazenamento, confirmando o cache.
