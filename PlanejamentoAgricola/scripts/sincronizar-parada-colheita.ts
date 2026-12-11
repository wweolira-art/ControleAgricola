import { paradaColheitaOrdsUrl } from "../server/indicadores/colheita-producao.js";
import { sincronizarParadasColheitaLocal } from "../server/indicadores/parada-colheita-store.js";

const result = await sincronizarParadasColheitaLocal(paradaColheitaOrdsUrl());
console.log(`Sincronização concluída: ${result.importados} paradas de colheita importadas para o SQLite local (${result.paginasOrds} página(s) da ORDS).`);
