/** Uma lista em texto corrido: "BA", "BA e MT", "BA, MT e SP". */
export function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}
