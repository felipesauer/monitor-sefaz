/**
 * Quando o aviso de coleta parada (`COLLECTION_STALE`) sai. O Worker e a API do
 * self-host vigiam cada um a sua coleta, com os mesmos prazos.
 */

/** Sem rodada nova há este tempo, a coleta é dada como parada. */
export const COLLECTION_STALE_AFTER_MS = 30 * 60_000;
/** Enquanto seguir parada, o aviso se repete neste intervalo. */
export const COLLECTION_REMIND_EVERY_MS = 6 * 60 * 60_000;
