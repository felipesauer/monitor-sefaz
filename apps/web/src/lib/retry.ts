/** Tenta de novo uma vez, depois de uma pausa: uma falha passageira da rede não prende a página. */
export async function retryOnce<T>(load: () => Promise<T>, delayMs = 1_500): Promise<T> {
  try {
    return await load();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return load();
  }
}
