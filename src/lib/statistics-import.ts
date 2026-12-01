import type { Metric } from './employment-data';

export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
  }
  return String(value).trim();
}

export function parseMonth(value: unknown): string | null {
  const text = cellText(value).replace(/\s/g, '');
  const separated = /^(19\d{2}|20\d{2})(?:년|[./-])(0?[1-9]|1[0-2])(?:월|\.)?$/.exec(text);
  const fullDate = /^(19\d{2}|20\d{2})([-./])(0?[1-9]|1[0-2])\2(?:0[1-9]|[12]\d|3[01])$/.exec(text);
  const compact = /^(19\d{2}|20\d{2})(0[1-9]|1[0-2])$/.exec(text);
  if (fullDate) return `${fullDate[1]}-${fullDate[3].padStart(2, '0')}`;
  const match = separated ?? compact;
  return match ? `${match[1]}-${match[2].padStart(2, '0')}` : null;
}

export type CountUnit = 'thousands' | 'people' | 'tenThousands';

export function detectCountUnit(text: string): CountUnit | null {
  if (/만\s*명/.test(text)) return 'tenThousands';
  if (/천\s*명/.test(text)) return 'thousands';
  if (/\(\s*명\s*\)|단위\s*[:：]?\s*명(?:\s|$)|^명$/.test(text.trim())) return 'people';
  return null;
}

export function readMetricValue(
  raw: unknown,
  metric: Metric,
  countUnit: CountUnit,
  excelPercent: boolean,
) {
  const text = cellText(raw).normalize('NFKC').replace(/−/g, '-');
  if (/^(?:[-–—.…]+|N\/A|#N\/A|NA|X|비공개|없음)?$/i.test(text)) return null;
  const isCount = metric === 'employedCount';
  const match = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(천\s*명|만\s*명|명|%)?$/.exec(text);
  if (typeof raw !== 'number' && !match) throw new Error('invalid');
  let value = typeof raw === 'number' ? raw : Number(match![1].replace(/,/g, ''));
  const suffix = match?.[2]?.replace(/\s/g, '');
  if (isCount) {
    const explicitUnit = suffix === '명' ? 'people' : suffix === '천명' ? 'thousands' : suffix === '만명' ? 'tenThousands' : null;
    if (suffix === '%' || excelPercent || (explicitUnit && explicitUnit !== countUnit)) throw new Error('unit');
    if (countUnit === 'people') value /= 1000;
    if (countUnit === 'tenThousands') value *= 10;
  } else {
    if (suffix && suffix !== '%') throw new Error('unit');
    if (typeof raw === 'number' && excelPercent) value = Number((raw * 100).toPrecision(15));
  }
  if (!Number.isFinite(value) || value < 0 || (!isCount && value > 100)) throw new Error('range');
  return value;
}
