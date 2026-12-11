import { sincronizarPrecoRaioLocal } from "../server/colheita/preco-raio.js";

const result = await sincronizarPrecoRaioLocal();
console.log(`Sincronização concluída: ${result.importados} preços por raio importados para o SQLite local (${result.paginasOrds} página(s) da ORDS).`);
