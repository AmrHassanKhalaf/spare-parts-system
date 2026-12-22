export function formatMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;
}

export function formatNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return Number(val).toLocaleString('en-US');
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function statusLabel(status: string): string {
  if (status === 'discontinued') return 'متوقفة';
  if (status === 'under_review') return 'قيد المراجعة';
  return 'نشطة';
}

export function statusBadgeClass(status: string): string {
  if (status === 'discontinued') return 'badge badge-danger';
  if (status === 'under_review') return 'badge badge-warning';
  return 'badge badge-success';
}

export function normalizePartFileName(filename: string): string {
  const base = filename.split('/').pop()?.split('\\').pop() || filename;
  const noExt = base.replace(/\.[^.]+$/, '');
  return noExt.replace(/[\s\u00A0]+/g, '').toUpperCase();
}
