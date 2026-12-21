/** Um webservice como a página da SEFAZ-MS publica. */
export interface Webservice {
  nome: string;
  ultimoStatus: string | null;
  horarioConsulta: string | null;
}

/** Um modelo da página com só o StatusServico. */
export const model = (
  nome: string,
  ultimoStatus: string | null,
  horarioConsulta: string | null = '2026-12-21T15:14:05.0000000+00:00'
): { nome: string; webservices: Webservice[] } => ({
  nome,
  webservices: [
    { nome: 'Autorizacao', ultimoStatus: 'Verde', horarioConsulta },
    { nome: 'StatusServico', ultimoStatus, horarioConsulta },
  ],
});

/**
 * Monta uma página no formato da SEFAZ-MS: o payload do React Server Components
 * em dois `self.__next_f.push`, com o quadro de homologação antes do de produção
 * e o corte entre os dois pedaços no meio de um quadro.
 */
export function page(production: unknown[] | null, homologation: unknown[] = []): string {
  const rows = [
    `1:"$Sreact.fragment"`,
    `24:["$","$L29",null,${JSON.stringify({ endpoint: { nome: 'Homologação', modelosDaNota: homologation } })}]`,
    ...(production
      ? [
          `25:["$","$L29",null,${JSON.stringify({ endpoint: { nome: 'Produção', modelosDaNota: production } })}]`,
        ]
      : []),
  ];
  const payload = `${rows.join('\n')}\n`;
  const cut = Math.floor(payload.length / 2);
  const push = (text: string): string =>
    `<script>self.__next_f.push([1,${JSON.stringify(text)}])</script>`;
  return `<html><body><div class="spinner s3"></div>${push(payload.slice(0, cut))}${push(payload.slice(cut))}</body></html>`;
}
