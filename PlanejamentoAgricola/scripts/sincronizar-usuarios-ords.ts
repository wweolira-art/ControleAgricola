import { sincronizarUsuariosOrds } from "../server/auth.js";
import { loadEnvFile } from "../server/oracle.js";

loadEnvFile();
const resultado = await sincronizarUsuariosOrds();
console.log(`Sincronização concluída: ${resultado.importados} usuários importados/atualizados no SQLite (${resultado.registrosOrds} registros recebidos da ORDS).`);
