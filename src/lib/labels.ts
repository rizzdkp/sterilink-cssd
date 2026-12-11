import type {
  CaseStatus,
  LineOutcome,
  LossKind,
  LossOrigin,
  LossStatus,
  PackagePosition,
  QualityStatus,
  RecallItemStatus,
  RecallUnitAckStatus,
} from '@/generated/prisma/enums';
import type { Tone } from './format';

export const CASE_STATUS: Record<CaseStatus, { label: string; tone: Tone }> = {
  RECEIVED: { label: 'Menunggu dekontaminasi', tone: 'neutral' },
  INSPECTION: { label: 'Menunggu inspeksi', tone: 'progress' },
  PACKING: { label: 'Siap dikemas', tone: 'wait' },
  PACKAGED: { label: 'Dikemas', tone: 'pass' },
  INCOMPLETE: { label: 'Ditahan: komponen kurang', tone: 'hold' },
};

export const LOSS_STATUS: Record<LossStatus, { label: string; tone: Tone }> = {
  REPORTED: { label: 'Dilaporkan', tone: 'hold' },
  REQUESTED: { label: 'Diajukan pengadaan', tone: 'wait' },
  REPLACED: { label: 'Diganti', tone: 'pass' },
  FOUND: { label: 'Ditemukan', tone: 'pass' },
};

export const LOSS_KIND: Record<LossKind, string> = { MISSING: 'Hilang', DAMAGED: 'Rusak' };

export const LOSS_ORIGIN: Record<LossOrigin, string> = {
  UNIT: 'Dilaporkan unit saat kirim',
  INSPECTION: 'Ditemukan saat inspeksi CSSD',
};

export const POSITION: Record<PackagePosition, string> = {
  CSSD: 'Di CSSD',
  AVAILABLE: 'Tersedia di rak',
  DISPATCHED: 'Dalam pengiriman',
  RECEIVED: 'Diterima unit',
  USED: 'Sudah digunakan',
  RETURNED: 'Kembali ke CSSD',
};

export const QUALITY: Record<QualityStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Belum dilepas', tone: 'neutral' },
  RELEASED: { label: 'Dilepas', tone: 'pass' },
  HOLD: { label: 'Ditahan', tone: 'hold' },
  REJECTED: { label: 'Ditolak', tone: 'hold' },
};

export const LINE_OUTCOME: Record<LineOutcome, { label: string; tone: Tone }> = {
  PENDING: { label: 'Menunggu konfirmasi', tone: 'wait' },
  RECEIVED: { label: 'Diterima', tone: 'pass' },
  REJECTED: { label: 'Ditolak unit', tone: 'hold' },
};

export const RECALL_ITEM: Record<RecallItemStatus, { label: string; tone: Tone }> = {
  IDENTIFIED: { label: 'Belum ditindaklanjuti', tone: 'wait' },
  RECOVERED: { label: 'Berhasil ditarik', tone: 'pass' },
  USED: { label: 'Sudah digunakan', tone: 'hold' },
  NOT_FOUND: { label: 'Belum ditemukan', tone: 'hold' },
};

export const RECALL_UNIT_ACK: Record<RecallUnitAckStatus, { label: string; tone: Tone }> = {
  QUARANTINED: { label: 'Sudah dikarantina', tone: 'wait' },
  RETURNED: { label: 'Sudah dikembalikan', tone: 'pass' },
};

export const REQUEST_STATUS: Record<'OPEN' | 'PARTIAL' | 'FULFILLED' | 'CANCELLED', { label: string; tone: Tone }> = {
  OPEN: { label: 'Menunggu dipenuhi', tone: 'wait' },
  PARTIAL: { label: 'Sebagian terkirim', tone: 'progress' },
  FULFILLED: { label: 'Terpenuhi', tone: 'pass' },
  CANCELLED: { label: 'Dibatalkan', tone: 'neutral' },
};

export const MANIFEST_STATUS: Record<'OPEN' | 'COMPLETED', { label: string; tone: Tone }> = {
  OPEN: { label: 'Menunggu diterima', tone: 'wait' },
  COMPLETED: { label: 'Selesai', tone: 'pass' },
};

export const MANIFEST_LINE: Record<'PENDING' | 'RECEIVED' | 'NOT_ARRIVED', { label: string; tone: Tone }> = {
  PENDING: { label: 'Belum diterima', tone: 'wait' },
  RECEIVED: { label: 'Diterima', tone: 'pass' },
  NOT_ARRIVED: { label: 'Tidak tiba', tone: 'hold' },
};

/** Ringkasan satu kekurangan untuk dibaca petugas, misalnya "Gagang pisau no. 3: 1 hilang". */
export function lossSummary(loss: { name: string; quantity: number; kind: keyof typeof LOSS_KIND }) {
  return `${loss.name}: ${loss.quantity} ${LOSS_KIND[loss.kind].toLowerCase()}`;
}
