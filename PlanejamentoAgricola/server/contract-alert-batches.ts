/** Mantém cada aviso inteiro e reserva espaço para a formatação e o cabeçalho. */
export function splitContractAlertBatches<T>(items: T[], header: string, format: (item: T) => string, maxLength = 3500) {
  const batches: { items: T[]; text: string }[] = [];
  let batch: { items: T[]; text: string } = { items: [], text: header };
  for (const item of items) {
    const formatted = format(item);
    if (header.length + 1 + formatted.length > maxLength) throw new Error("Um aviso de contrato excede o tamanho permitido para envio ao Telegram.");
    if (batch.text.length + 1 + formatted.length > maxLength) {
      batches.push(batch);
      batch = { items: [], text: header };
    }
    batch.items.push(item);
    batch.text += `\n${formatted}`;
  }
  if (batch.items.length) batches.push(batch);
  return batches;
}
