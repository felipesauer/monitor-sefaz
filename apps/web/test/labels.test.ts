import { describe, it, expect } from 'vitest';
import { UF_NAME, formatLatency, formatPercent, latencyText } from '../src/lib/labels.js';

describe('UF_NAME', () => {
  it('nomeia as 27 UFs a partir do catalog', () => {
    expect(Object.keys(UF_NAME)).toHaveLength(27);
    expect(UF_NAME.SP).toBe('São Paulo');
    expect(UF_NAME.DF).toBe('Distrito Federal');
  });
});

describe('formatLatency', () => {
  it('0 é medição legítima (resposta rápida), não "n/d"', () => {
    // Regressão: 91 de 135 serviços têm tMed=0; tratar como "n/d" escondia o
    // tempo na maioria dos cards saudáveis.
    expect(formatLatency(0)).toEqual({ value: '<1', unit: 's' });
  });

  it('só ausência de medição (negativo / não-número) vira "n/d"', () => {
    expect(formatLatency(-1)).toEqual({ value: 'n/d', unit: '' });
    expect(formatLatency(NaN)).toEqual({ value: 'n/d', unit: '' });
  });

  it('≥ 1000ms exibe em segundos', () => {
    expect(formatLatency(1000)).toEqual({ value: '1,0', unit: 's' });
    expect(formatLatency(6000)).toEqual({ value: '6,0', unit: 's' });
    expect(formatLatency(1840)).toEqual({ value: '1,8', unit: 's' });
  });

  it('valores intermediários em ms', () => {
    expect(formatLatency(240)).toEqual({ value: '240', unit: 'ms' });
  });
});

describe('formatPercent', () => {
  it('usa vírgula decimal e não mostra casa decimal em número inteiro', () => {
    expect(formatPercent(99.9)).toBe('99,9%');
    expect(formatPercent(100)).toBe('100%');
    expect(formatPercent(66.66)).toBe('66,7%');
  });
});

describe('latencyText', () => {
  it('explica a medida do servidor com a mediana da última hora', () => {
    const text = latencyText('server');
    expect(text.label).toBe('Tempo do servidor');
    expect(text.hint).toBe('mediana da última hora');
    expect(text.title).toContain('abrir uma conexão segura');
  });

  it('diz quando a medida do servidor saiu de São Paulo', () => {
    const text = latencyText('server', 'sao-paulo');
    expect(text.label).toBe('Tempo do servidor');
    expect(text.hint).toBe('mediana da última hora, medida de São Paulo');
    expect(text.title).toContain('São Paulo');
  });

  it('mantém o texto da página da fonte quando a medida é da fonte ou falta', () => {
    expect(latencyText('source').label).toBe('Tempo de acesso');
    expect(latencyText(undefined).chart).toBe('Tempo de acesso à página da fonte');
  });
});
