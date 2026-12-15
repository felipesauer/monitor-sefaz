import type { IncidentArchiveDTO } from './incident-archive.js';

/** Arquivo de ocorrências vazio, sem Zod (o site importa pela entrada `lite`). */
export function emptyIncidentArchive(): IncidentArchiveDTO {
  const zero = new Date(0).toISOString();
  return { v: 1, since: zero, updatedAt: zero, runs: [] };
}
