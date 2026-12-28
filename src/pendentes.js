// Lê os IDs de /desafios/pendentes. Aceita lista direta ou dentro de um objeto.
// Devolve null quando não dá para entender a resposta.
export function lerPendentes(texto) {
  let dados;
  try { dados = JSON.parse(texto); } catch { return null; }
  const lista = Array.isArray(dados) ? dados
    : dados && typeof dados === 'object' ? Object.values(dados).find(Array.isArray) : null;
  if (!lista) return dados && [dados.pendentes, dados.total].includes(0) ? new Set() : null;
  const ids = lista.map((x) => (x && typeof x === 'object' ? x.id : x));
  return ids.some((id) => id === undefined || id === null) ? null : new Set(ids.map(String));
}
