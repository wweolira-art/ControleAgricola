import { sincronizarFazendaUsinaLocal } from "../server/colheita/fazenda-usina.js";

const result = await sincronizarFazendaUsinaLocal();
console.log(`Sincronização concluída: ${result.importados} mapeamentos fazenda/usina importados para o SQLite local (${result.paginasOrds} página(s) da ORDS).`);
