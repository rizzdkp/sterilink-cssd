import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr';
import Image from 'next/image';
import Link from 'next/link';
import type { Task } from '@/server/pages';
import type { QueueSummary } from '@/server/queue/service';

// Kalimat ringkasan dirakit dari hitungan server, tidak pernah dari angka contoh.
function summaryLine(summary: QueueSummary): string {
  const waiting = summary.awaitingEvidence + summary.readyForReview + summary.held;
  if (summary.total === 0) return 'Belum ada batch di antrean fasilitas ini.';
  if (waiting === 0) return 'Tidak ada batch yang menunggu keputusan mutu saat ini.';

  const parts: string[] = [];
  if (summary.readyForReview > 0) parts.push(`${summary.readyForReview} siap ditinjau`);
  if (summary.awaitingEvidence > 0) parts.push(`${summary.awaitingEvidence} menunggu hasil indikator`);
  if (summary.held > 0) parts.push(`${summary.held} ditahan`);
  return `${waiting} batch menunggu keputusan mutu: ${parts.join(', ')}.`;
}

/**
 * Spanduk antrean. Untuk peran stasiun (penerimaan, pengemasan, mesin, distribusi,
 * supervisor) isinya daftar pekerjaan peran itu dengan tautan ke layar kerjanya;
 * peran lain melihat ringkasan keputusan mutu.
 */
export function CssdQueueBanner({ summary, tasks, station }: { summary: QueueSummary; tasks?: Task[]; station?: string }) {
  const pending = (tasks ?? []).filter((task) => task.count > 0);
  const showTasks = tasks !== undefined && tasks.length > 0;
  return (
    <section className="cssd-queue-banner" aria-labelledby="banner-judul">
      <Image
        className="cssd-queue-banner__art"
        src="/images/cssd/cssd-queue-banner.png"
        alt=""
        width={2172}
        height={724}
        sizes="(max-width: 767px) 1px, (max-width: 1100px) 100vw, 1288px"
        priority
      />
      <div className="cssd-queue-banner__copy">
        <h2 id="banner-judul">{showTasks ? `Tugas Anda di ${station}` : 'Sterilisasi Sentral'}</h2>
        {!showTasks ? (
          <p>{summaryLine(summary)}</p>
        ) : pending.length === 0 ? (
          <p>Tidak ada pekerjaan yang menunggu di stasiun Anda saat ini.</p>
        ) : (
          <ul className="task-list">
            {pending.map((task) => (
              <li key={task.label}>
                <Link href={task.href} className="task-list__link">
                  <span className="task-list__count num">{task.count}</span>
                  <span>{task.label}</span>
                  <ArrowRightIcon aria-hidden size={16} weight="bold" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
