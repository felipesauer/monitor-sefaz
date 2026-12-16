import { Fragment } from 'react';

interface DocNamesProps {
  /** Os nomes na ordem do texto, como "NF-e" e "NFC-e". */
  names: string[];
  /** O que vem antes do último nome: "e" fecha a lista; "," a deixa aberta. */
  last?: 'e' | ',';
}

/**
 * Uma lista de documentos em texto corrido sem quebrar a linha no hífen:
 * sem isso, "MDF-e" vira "MDF-" numa linha e "e" na seguinte.
 */
export function DocNames({ names, last = 'e' }: DocNamesProps) {
  return (
    <>
      {names.map((name, i) => (
        <Fragment key={name}>
          {i > 0 && (i === names.length - 1 && last === 'e' ? ' e ' : ', ')}
          <span className="whitespace-nowrap">{name}</span>
        </Fragment>
      ))}
    </>
  );
}

/** Os oito documentos acompanhados, na ordem em que o site os lista. */
export const ALL_DOC_NAMES = ['NF-e', 'NFC-e', 'CT-e', 'MDF-e', 'DC-e', 'BP-e', 'NFCom', 'NF3e'];

/**
 * Texto corrido em que nenhuma palavra com hífen quebra no meio ("CT-e",
 * "off-line"): cada uma vira um trecho que não quebra a linha.
 */
export function NoHyphenBreak({ children }: { children: string }) {
  const parts = children.split(/(\S*\p{L}-\p{L}\S*)/u);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="whitespace-nowrap">
            {part}
          </span>
        ) : (
          part
        )
      )}
    </>
  );
}
