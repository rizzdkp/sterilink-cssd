import {
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  ClipboardTextIcon,
  ClockCountdownIcon,
  HandPalmIcon,
  HourglassIcon,
  MinusCircleIcon,
  XCircleIcon,
} from '@phosphor-icons/react/dist/ssr';
import type { Icon } from '@phosphor-icons/react';
import type { DeviceStatus, EvidenceOutcome, QueueStatus, StepOutcome } from '@/generated/prisma/enums';
import type { BackupVerificationStatus } from '@/server/backup';
import type { BowieDickTodayStatus } from '@/server/pages';
import { OUTCOME_META, STATUS_META, type Tone } from '@/lib/format';

// Status tidak pernah disampaikan lewat warna saja: setiap tag membawa ikon dan
// label tertulis, sehingga tetap terbaca pada layar pudar atau buta warna.
const STATUS_ICON: Record<QueueStatus, Icon> = {
  WAITING_PROCESS: ClockCountdownIcon,
  RUNNING: ArrowsClockwiseIcon,
  AWAITING_EVIDENCE: HourglassIcon,
  READY_FOR_REVIEW: ClipboardTextIcon,
  HELD: HandPalmIcon,
  RELEASED: CheckCircleIcon,
  REJECTED: XCircleIcon,
  CLOSED: MinusCircleIcon,
};

const OUTCOME_ICON: Record<EvidenceOutcome, Icon> = {
  PASS: CheckCircleIcon,
  PENDING: HourglassIcon,
  FAIL: XCircleIcon,
  NOT_REQUIRED: MinusCircleIcon,
};

export function CssdStatusTag({ status }: { status: QueueStatus }) {
  const meta = STATUS_META[status];
  const StatusIcon = STATUS_ICON[status];
  return (
    <span className={`tag tag--${meta.tone}`}>
      <StatusIcon aria-hidden weight="bold" size={14} />
      {meta.label}
    </span>
  );
}

/**
 * Hasil indikator. Hijau hanya bila hasilnya memenuhi DAN waktu hasilnya tercatat:
 * hasil tanpa waktu belum bisa diverifikasi dan tampil netral.
 */
export function OutcomeTag({ outcome, observedAt }: { outcome: EvidenceOutcome; observedAt?: string | null }) {
  const unverified = (outcome === 'PASS' || outcome === 'FAIL') && observedAt === null;
  const meta = unverified ? { label: 'Belum terverifikasi', tone: 'neutral' as const } : OUTCOME_META[outcome];
  const OutcomeIcon = unverified ? OUTCOME_ICON.PENDING : OUTCOME_ICON[outcome];
  return (
    <span className={`tag tag--${meta.tone}`}>
      <OutcomeIcon aria-hidden weight="bold" size={14} />
      {meta.label}
    </span>
  );
}

/** Tag status umum untuk tahap kasus, posisi paket, serah terima dan recall. */
export function Tag({ label, tone }: { label: string; tone: Tone }) {
  return <span className={`tag tag--${tone}`}>{label}</span>;
}

const BACKUP_STATUS_META: Record<BackupVerificationStatus, { label: string; tone: Tone; icon: Icon }> = {
  verified: { label: 'Berhasil', tone: 'pass', icon: CheckCircleIcon },
  failed: { label: 'Gagal', tone: 'hold', icon: XCircleIcon },
  unverified: { label: 'Belum terverifikasi', tone: 'neutral', icon: HourglassIcon },
};

/** Status verifikasi integritas backup: selalu tampil sebagai ikon dan teks, bukan warna saja. */
export function BackupStatusTag({ status }: { status: BackupVerificationStatus }) {
  const meta = BACKUP_STATUS_META[status];
  const StatusIcon = meta.icon;
  return (
    <span className={`tag tag--${meta.tone}`}>
      <StatusIcon aria-hidden weight="bold" size={14} />
      {meta.label}
    </span>
  );
}

const BOWIE_DICK_META: Record<BowieDickTodayStatus, { label: string; tone: Tone; icon: Icon }> = {
  PASS: { label: 'Lulus hari ini', tone: 'pass', icon: CheckCircleIcon },
  FAIL: { label: 'Gagal hari ini', tone: 'hold', icon: XCircleIcon },
  MISSING: { label: 'Belum diuji hari ini', tone: 'wait', icon: HourglassIcon },
};

/** Status uji Bowie-Dick harian pada zona waktu fasilitas: ikon dan teks tertulis. */
export function BowieDickStatusTag({ status }: { status: BowieDickTodayStatus }) {
  const meta = BOWIE_DICK_META[status];
  const StatusIcon = meta.icon;
  return (
    <span className={`tag tag--${meta.tone}`}>
      <StatusIcon aria-hidden weight="bold" size={14} />
      {meta.label}
    </span>
  );
}

const STEP_OUTCOME_META: Record<StepOutcome, { label: string; tone: Tone; icon: Icon }> = {
  PASS: { label: 'Lulus', tone: 'pass', icon: CheckCircleIcon },
  FAIL: { label: 'Gagal', tone: 'hold', icon: XCircleIcon },
};

/** Hasil lulus/gagal untuk riwayat uji Bowie-Dick dan kualifikasi ulang pemeliharaan. */
export function StepOutcomeTag({ outcome }: { outcome: StepOutcome }) {
  const meta = STEP_OUTCOME_META[outcome];
  const OutcomeIcon = meta.icon;
  return (
    <span className={`tag tag--${meta.tone}`}>
      <OutcomeIcon aria-hidden weight="bold" size={14} />
      {meta.label}
    </span>
  );
}

const DEVICE_FITNESS_META: Record<DeviceStatus, { label: string; tone: Tone; icon: Icon }> = {
  ACTIVE: { label: 'Layak pakai', tone: 'pass', icon: CheckCircleIcon },
  OUT_OF_SERVICE: { label: 'Tidak layak pakai', tone: 'hold', icon: XCircleIcon },
};

/** Kelayakan operasional mesin sterilisasi: ikon dan teks tertulis. */
export function DeviceFitnessTag({ status }: { status: DeviceStatus }) {
  const meta = DEVICE_FITNESS_META[status];
  const StatusIcon = meta.icon;
  return (
    <span className={`tag tag--${meta.tone}`}>
      <StatusIcon aria-hidden weight="bold" size={14} />
      {meta.label}
    </span>
  );
}
