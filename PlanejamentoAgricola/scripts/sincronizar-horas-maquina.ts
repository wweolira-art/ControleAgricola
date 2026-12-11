import { horasMaquinaOrdsUrl } from "../server/colheita/horas-maquina.js";
import { sincronizarHorasMaquinaLocal } from "../server/colheita/horas-maquina-store.js";

const result = await sincronizarHorasMaquinaLocal(horasMaquinaOrdsUrl());
console.log(`Sincronização concluída: ${result.importados} lançamentos de horas motor/elevador importados para o SQLite local (${result.paginasOrds} páginas da ORDS).`);
