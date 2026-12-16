import { DocumentType } from '@monitor-sefaz/contracts/lite';

export type DocumentFilter = DocumentType | 'ALL';

/** Os documentos com botão próprio, como no protótipo; os outros ficam em "Mais". */
const MAIN: { value: DocumentFilter; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: DocumentType.NFe, label: 'NF-e' },
  { value: DocumentType.NFCe, label: 'NFC-e' },
  { value: DocumentType.CTe, label: 'CT-e' },
  { value: DocumentType.MDFe, label: 'MDF-e' },
];

const MORE: { value: DocumentType; label: string }[] = [
  { value: DocumentType.DCe, label: 'DC-e' },
  { value: DocumentType.BPe, label: 'BP-e' },
  { value: DocumentType.NFCom, label: 'NFCom' },
  { value: DocumentType.NF3e, label: 'NF3e' },
];

const ON = {
  background: 'var(--surface)',
  color: 'var(--text)',
  boxShadow: 'var(--shadow)',
};

/**
 * O filtro de documento da home, no cabeçalho do mapa: muda a cor do mapa, a
 * faixa "Por documento", as ocorrências e os cards dos estados.
 */
export function DocFilterGroup({
  value,
  onChange,
}: {
  value: DocumentFilter;
  onChange: (value: DocumentFilter) => void;
}) {
  const inMore = MORE.some((d) => d.value === value);
  return (
    <div
      role="group"
      aria-label="Documento"
      className="flex flex-wrap gap-1 rounded-[9px] p-[3px] text-[13px] font-semibold"
      style={{ background: 'var(--surface-2)' }}
    >
      {MAIN.map((d) => (
        <button
          key={d.value}
          type="button"
          aria-pressed={value === d.value}
          onClick={() => onChange(d.value)}
          className="rounded-[7px] px-2.5 py-1.5 transition-colors"
          style={value === d.value ? ON : { color: 'var(--text-dim)' }}
        >
          {d.label}
        </button>
      ))}
      <select
        aria-label="Outros documentos"
        value={inMore ? value : ''}
        onChange={(e) => onChange((e.target.value || 'ALL') as DocumentFilter)}
        className="rounded-[7px] bg-transparent px-1.5 py-1.5 font-semibold outline-none"
        style={inMore ? ON : { color: 'var(--text-dim)' }}
      >
        <option value="">Mais</option>
        {MORE.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </select>
    </div>
  );
}
